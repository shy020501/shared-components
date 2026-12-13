import ipaddress
import math
import re
import smtplib
import ssl
import threading
from contextlib import suppress
from email.header import Header
from email.message import EmailMessage
from email.policy import SMTP, compat32
from email.utils import formatdate
from pathlib import Path
from typing import BinaryIO

from ._message import Email, RecipientResult, SendResult, _domain, _Outcome


def _mime(message: Email) -> bytes:
    mail = EmailMessage(policy=SMTP)
    mail["Date"] = formatdate(usegmt=True)
    mail.set_content(message.text, charset="utf-8", cte="base64")
    if message.html is not None:
        mail.add_alternative(message.html, subtype="html", charset="utf-8", cte="base64")
    # Encode the complete subject, including leading spaces. The default
    # header folder can lose spaces between encoded words on Python 3.10.
    mail.policy = compat32.clone(linesep="\r\n")
    mail["From"] = message.sender
    mail["To"] = ", ".join(message.recipients)
    mail["Subject"] = Header(message.subject, "utf-8", header_name="Subject")
    return mail.as_bytes()


def _host_valid(host: str) -> bool:
    if type(host) is not str or not host.isascii() or "%" in host:
        return False
    try:
        ipaddress.ip_address(host)
        return True
    except ValueError:
        return _domain(host) and not re.fullmatch(r"[0-9.]+", host)


def _context(ca_file: str | Path | None) -> ssl.SSLContext:
    # Avoid the implicit SSLKEYLOGFILE writer of create_default_context().
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    if ca_file is None:
        context.load_default_certs()
        return context
    if isinstance(ca_file, (str, Path)) and str(ca_file):
        try:
            context.load_verify_locations(cafile=ca_file)
            return context
        except (OSError, ValueError):
            pass
    # Outside the except block so neither the path nor an exception chain escapes.
    raise ValueError("invalid ca_file")


class _Replies:
    """Reject truncated replies before smtplib can treat a bare prefix as success."""

    def __init__(self, stream: BinaryIO):
        self.stream = stream
        self.continuation: bytes | None = None
        self._reset()

    def _reset(self) -> None:
        self.remaining_bytes = 64 * 1024
        self.remaining_lines = 128

    def readline(self, limit: int) -> bytes:
        if not self.remaining_lines or not self.remaining_bytes:
            raise smtplib.SMTPServerDisconnected("SMTP reply limit exceeded")
        line = self.stream.readline(min(limit, self.remaining_bytes))
        self.remaining_bytes -= len(line)
        self.remaining_lines -= 1
        if not re.fullmatch(rb"[2-5][0-9]{2}(?:[ -][^\r\n]*)?\r\n", line) or (
            self.continuation is not None and line[:3] != self.continuation
        ):
            raise smtplib.SMTPServerDisconnected("invalid SMTP reply")
        self.continuation = line[:3] if line[3:4] == b"-" else None
        if self.continuation is None:
            self._reset()
        return line

    def close(self) -> None:
        self.stream.close()


class _SMTP(smtplib.SMTP):
    def getreply(self) -> tuple[int, bytes]:
        # smtplib creates a fresh stream for the greeting and after STARTTLS.
        if self.file is None:
            self.file = _Replies(self.sock.makefile("rb"))
        return super().getreply()


class _SMTP_SSL(smtplib.SMTP_SSL, _SMTP):
    """Use the same bounded reply reader for implicit TLS."""


def _authenticate(client: smtplib.SMTP, username: str, password: str) -> bool:
    # login() retries other advertised mechanisms after a credential failure.
    methods = client.esmtp_features.get("auth", "").upper().split()
    client.user, client.password = username, password
    if "PLAIN" in methods:
        method, respond, remaining = "PLAIN", client.auth_plain, 1
        initial_size = len(username) + len(password) + 2
    elif "LOGIN" in methods:
        method, respond, remaining = "LOGIN", client.auth_login, 2
        initial_size = len(username)
    else:
        return False

    def once(challenge: bytes | None = None) -> str:
        nonlocal remaining
        if not remaining:
            raise smtplib.SMTPException("unexpected authentication challenge")
        remaining -= 1
        return respond(challenge)

    # Both command prefixes occupy 11 bytes. Include CRLF and base64 padding.
    inline = 11 + 4 * ((initial_size + 2) // 3) + 2 <= 512
    code, _ = client.auth(method, once, initial_response_ok=inline)
    return code == 235 and not remaining


class SmtpSender:
    """Open a verified TLS connection for each synchronous submission."""

    def __init__(
        self,
        host: str,
        port: int,
        *,
        security: str = "tls",
        timeout: float = 10.0,
        username: str | None = None,
        password: str | None = None,
        ca_file: str | Path | None = None,
    ) -> None:
        if not _host_valid(host):
            raise ValueError("invalid SMTP host")
        if type(port) is not int or not 1 <= port <= 65535:
            raise ValueError("invalid SMTP port")
        if type(security) is not str or security not in ("tls", "starttls"):
            raise ValueError("invalid security mode")
        if (
            type(timeout) not in (int, float)
            or not 0 < timeout <= threading.TIMEOUT_MAX
            or not math.isfinite(timeout)
        ):
            raise ValueError("invalid socket timeout")
        if username is not None or password is not None:
            if not all(
                type(value) is str and value.isascii() and value.isprintable() and value
                for value in (username, password)
            ):
                raise ValueError("invalid SMTP credentials")
        self._host = host
        self._port = port
        self._security = security
        self._timeout = float(timeout)
        self._username = username
        self._password = password
        self._context = _context(ca_file)

    def send(self, message: Email) -> SendResult:
        if not isinstance(message, Email):
            raise ValueError("expected Email")
        payload = _mime(message)
        refused: dict[int, int] = {}

        def finish(status: _Outcome, error: str | None, code: int | None = None) -> SendResult:
            results = tuple(
                RecipientResult(i, "rejected", refused[i])
                if i in refused
                else RecipientResult(i, status, code)
                for i in range(len(message.recipients))
            )
            if status == "accepted" and refused:
                return SendResult("partial", results, "recipients")
            return SendResult(status, results, error)

        if self._security == "tls":
            client = _SMTP_SSL(
                local_hostname="[127.0.0.1]", timeout=self._timeout, context=self._context
            )
        else:
            client = _SMTP(local_hostname="[127.0.0.1]", timeout=self._timeout)
        # Python 3.10 uses the constructor host for SNI even with explicit connect().
        client._host = self._host
        stage = "connect"
        sending = False
        try:
            if client.connect(self._host, self._port)[0] != 220:
                return finish("failed", stage)
            # Pass an explicit placeholder to avoid implicit FQDN lookups during
            # construction, then greet with the address of the connected socket.
            local_ip = client.sock.getsockname()[0]
            client.local_hostname = f"[IPv6:{local_ip}]" if ":" in local_ip else f"[{local_ip}]"
            if self._security == "starttls":
                stage = "starttls"
                client.starttls(context=self._context)
            stage = "greeting"
            if client.ehlo()[0] != 250:
                return finish("failed", stage)
            if self._username is not None and self._password is not None:
                stage = "authentication"
                if not _authenticate(client, self._username, self._password):
                    return finish("failed", stage)

            stage = "envelope"
            code, _ = client.mail(message.sender)
            if 400 <= code < 600:
                return finish("rejected", stage, code)
            if code != 250:
                return finish("failed", stage)
            for i, address in enumerate(message.recipients):
                code, _ = client.rcpt(address)
                if 400 <= code < 600:
                    refused[i] = code
                    if code == 421:
                        break
                elif code not in (250, 251, 252):
                    return finish("failed", stage)
            if len(refused) == len(message.recipients):
                return finish("rejected", "recipients")
            if code == 421:
                return finish("failed", stage)

            # Split DATA at 354 to distinguish a lost prompt from a lost receipt.
            stage = "data"
            code, _ = client.docmd("DATA")
            if 400 <= code < 600:
                return finish("rejected", stage, code)
            if code != 354:
                return finish("failed", stage)
            wire = re.sub(rb"(?m)^\.", b"..", payload) + b".\r\n"
            sending = True
            client.send(wire)
            code, _ = client.getreply()
            if 400 <= code < 600:
                return finish("rejected", stage, code)
            if code != 250:
                return finish("unknown", stage)
            with suppress(OSError, ValueError):
                client.quit()
            return finish("accepted", None, code)
        except (OSError, ValueError) as exc:
            if isinstance(exc, ssl.SSLError):
                stage = "tls"
            elif isinstance(exc, TimeoutError) or isinstance(exc.__context__, TimeoutError):
                stage = "timeout"
            return finish("unknown" if sending else "failed", stage)
        finally:
            with suppress(OSError):
                client.close()
