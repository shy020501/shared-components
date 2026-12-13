import base64
import socket
import ssl
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack, contextmanager
from dataclasses import dataclass, field, replace
from email import policy
from email.parser import BytesParser
from unittest.mock import Mock

import pytest
from shared_notification_email import Email, RecipientResult, SendResult, SmtpSender

MESSAGE = Email(
    "notify@example.invalid",
    ("a@example.invalid", "b@example.invalid"),
    "상태 확인 ✉",
    "body-marker\n.\n..다음 줄",
    "<p>html-marker</p>",
)
AUTH = {"username": "user-marker", "password": "password-marker"}
ECHO = b"server-marker password-marker body-marker a@example.invalid"


@dataclass
class Capture:
    commands: list[bytes] = field(default_factory=list)
    bodies: list[bytes] = field(default_factory=list)
    authenticated: bool = False
    inline: bool = False
    responses: int = 0
    connections: int = 0
    active: int = 0
    closed_by_peer: bool = False


def large_reply(code, size):
    # 128 lines of 512 bytes including CRLF. Vary each limit separately.
    if size == "lines":
        return (code + b"-a\r\n") * 128 + code + b" ok\r\n"
    last = 507 if size == "bytes" else 506
    return (code + b"-" + b"a" * 506 + b"\r\n") * 127 + code + b" " + b"b" * last + b"\r\n"


def send_over_limit(conn, stream, capture, code, size):
    assert size in ("lines", "bytes")
    reply = large_reply(code, size)
    if size == "bytes":
        # Keep the limit and the extra byte in the same final TLS write.
        conn.sendall(reply[:-1024])
        reply = reply[-1024:]
    conn.sendall(reply)
    try:
        command = stream.readline()
    except (ConnectionResetError, BrokenPipeError):
        # A peer closing with unread bytes can reset the TCP connection.
        # An SSL read can also report a broken pipe during that shutdown.
        pass
    else:
        assert command == b"", "unexpected command after over-limit reply"
    capture.closed_by_peer = True


def authenticate(conn, stream, capture, args, scenario):
    method, _, token = args.partition(b" ")
    capture.inline = bool(token)
    if not token:
        conn.sendall(b"334 \r\n")
        token = stream.readline()
    capture.responses += 1
    if method == b"PLAIN":
        password = b"password-marker"
        if scenario.startswith("plain-"):
            password = b"x" * int(scenario.split("-")[1])
        capture.authenticated = base64.b64decode(token) == b"\x00user-marker\x00" + password
    else:
        assert method == b"LOGIN"
        conn.sendall(b"334 UGFzc3dvcmQ6\r\n")
        capture.responses += 1
        expected_user = b"x" * 400 if scenario == "long_login" else b"user-marker"
        capture.authenticated = (
            base64.b64decode(token) == expected_user
            and base64.b64decode(stream.readline()) == b"password-marker"
        )
    if scenario.startswith("extra_"):
        conn.sendall(b"334 UGFzc3dvcmQ6\r\n")
        if stream.readline():
            capture.responses += 1
        return
    conn.sendall(b"235 ok\r\n" if capture.authenticated else b"535 " + ECHO + b"\r\n")


def serve(listener, context, capture, security, scenario, rcpt):
    conn, _ = listener.accept()
    capture.connections += 1
    capture.active += 1
    try:
        with ExitStack() as stack:
            stack.enter_context(conn)
            conn.settimeout(4)
            if security == "tls":
                conn = stack.enter_context(context.wrap_socket(conn, server_side=True))
            stream = stack.enter_context(conn.makefile("rb"))
            if scenario == "early_disconnect":
                return
            if scenario in ("initial", "initial_bytes"):
                size = "bytes" if scenario == "initial_bytes" else "lines"
                return send_over_limit(conn, stream, capture, b"220", size)
            conn.sendall(b"220 mail.example.invalid\r\n")
            recipients = iter(rcpt)
            while line := stream.readline():
                command, _, args = line.rstrip(b"\r\n").partition(b" ")
                verb = command.upper()
                secure = isinstance(conn, ssl.SSLSocket)
                assert secure or verb in (b"EHLO", b"STARTTLS")
                prefix, sep, rest = line.strip().partition(b":")
                # CPython releases differ in the case of FROM and TO.
                normalized = prefix.lower() + sep + rest if sep else line.strip()
                capture.commands.append(verb if verb == b"AUTH" else normalized)
                if verb == b"EHLO":
                    if scenario == "post_tls" and secure or scenario == "before_tls" and not secure:
                        return send_over_limit(conn, stream, capture, b"250", "lines")
                    if not secure:
                        flags = b"AUTH PLAIN" if scenario == "no_upgrade" else b"STARTTLS"
                    elif scenario == "no_auth":
                        flags = b"SIZE 1000000"
                    elif scenario in ("login", "extra_login", "long_login"):
                        flags = b"AUTH LOGIN"
                    else:
                        flags = b"AUTH PLAIN LOGIN"
                    conn.sendall(b"250-mail.example.invalid\r\n250 " + flags + b"\r\n")
                elif verb == b"STARTTLS":
                    conn.sendall(b"220 ready\r\n")
                    stream.close()
                    conn = stack.enter_context(context.wrap_socket(conn, server_side=True))
                    stream = stack.enter_context(conn.makefile("rb"))
                elif verb == b"AUTH":
                    assert len(line) <= 512
                    authenticate(conn, stream, capture, args, scenario)
                elif verb == b"MAIL":
                    conn.sendall(b"553 denied\r\n" if scenario == "mail" else b"250 ok\r\n")
                elif verb == b"RCPT":
                    code = next(recipients)
                    if code is None:
                        return
                    conn.sendall(str(code).encode() + b" " + ECHO + b"\r\n")
                elif verb == b"DATA":
                    if scenario.startswith("prompt-"):
                        size = scenario.removeprefix("prompt-")
                        return send_over_limit(conn, stream, capture, b"354", size)
                    if scenario == "no_prompt":
                        return
                    if scenario == "refuse_prompt":
                        conn.sendall(b"554 refused\r\n")
                        continue
                    if scenario == "stall_prompt":
                        continue
                    conn.sendall(b"354 ready\r\n")
                    body = bytearray()
                    while (chunk := stream.readline()) != b".\r\n":
                        assert chunk
                        body.extend(chunk.removeprefix(b"."))
                    capture.bodies.append(bytes(body))
                    if scenario == "drop":
                        return
                    if scenario == "truncate":
                        conn.sendall(b"250 ok")
                        return
                    if scenario == "stall":
                        continue
                    if scenario == "final-exact":
                        conn.sendall(large_reply(b"250", "exact"))
                    elif scenario.startswith("final-"):
                        size = scenario.removeprefix("final-")
                        return send_over_limit(conn, stream, capture, b"250", size)
                    elif scenario == "bad_reply":
                        conn.sendall(b"250-incomplete\r\n450 unrelated\r\n")
                    elif scenario == "refuse_body":
                        conn.sendall(b"451 " + ECHO + b"\r\n")
                    else:
                        conn.sendall(b"250 queued\r\n")
                elif verb == b"QUIT":
                    if scenario == "large_quit":
                        return send_over_limit(conn, stream, capture, b"221", "lines")
                    if scenario == "quit":
                        return
                    conn.sendall(b"221 bye\r\n")
                else:
                    raise AssertionError("unexpected SMTP command")
            capture.closed_by_peer = True
    except ssl.SSLError:
        if scenario != "bad_cert":
            raise
    finally:
        capture.active -= 1


@contextmanager
def smtp(cert, security="tls", scenario="ok", rcpt=(250, 250)):
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(*cert)
    capture = Capture()
    with socket.socket() as listener, ThreadPoolExecutor(max_workers=1) as pool:
        listener.bind(("127.0.0.1", 0))
        listener.settimeout(4)
        listener.listen()
        work = pool.submit(serve, listener, context, capture, security, scenario, rcpt)
        yield listener.getsockname(), capture
        work.result(timeout=5)
        assert capture.connections == 1 and capture.active == 0


@pytest.fixture(autouse=True)
def check_cleanup_and_secrets(monkeypatch, loopback_only, caplog, capsys, tmp_path):
    sockets = []
    wrap = ssl.SSLContext.wrap_socket

    def track(self, *args, **kwargs):
        sock = wrap(self, *args, **kwargs)
        sockets.append(sock)
        return sock

    monkeypatch.setattr(ssl.SSLContext, "wrap_socket", track)
    monkeypatch.setenv("SSLKEYLOGFILE", str(tmp_path / "keys"))
    expected_connections = [1]
    yield expected_connections
    assert not (tmp_path / "keys").exists()
    assert len(loopback_only) == expected_connections[0]
    assert all(sock.fileno() == -1 for sock in sockets)
    output = caplog.text + "".join(capsys.readouterr())
    assert "marker" not in output and "example.invalid" not in output
    assert base64.b64encode(b"\0user-marker\0password-marker").decode() not in output


@pytest.mark.parametrize(
    ("security", "scenario", "html"),
    [
        ("tls", "ok", None),
        ("starttls", "login", MESSAGE.html),
        ("tls", "quit", MESSAGE.html),
    ],
)
def test_submission(certificates, security, scenario, html):
    cert = certificates[0]
    message = replace(MESSAGE, html=html)
    with smtp(cert, security, scenario, rcpt=(251, 250)) as (endpoint, capture):
        sender = SmtpSender(*endpoint, ca_file=cert[0], security=security, **AUTH)
        result = sender.send(message)
    assert result == SendResult(
        "accepted",
        (
            RecipientResult(0, "accepted", 250),
            RecipientResult(1, "accepted", 250),
        ),
        None,
    )
    assert capture.authenticated
    assert capture.commands == (
        ([b"ehlo [127.0.0.1]", b"STARTTLS"] if security == "starttls" else [])
        + [
            b"ehlo [127.0.0.1]",
            b"AUTH",
            b"mail from:<notify@example.invalid>",
            b"rcpt to:<a@example.invalid>",
            b"rcpt to:<b@example.invalid>",
            b"DATA",
            b"quit",
        ]
    )
    if scenario != "quit":
        assert capture.closed_by_peer
    (raw,) = capture.bodies
    mail = BytesParser(policy=policy.default).parsebytes(raw)
    assert mail["From"].addresses[0].addr_spec == message.sender
    assert tuple(a.addr_spec for a in mail["To"].addresses) == message.recipients
    assert mail["Subject"] == message.subject
    assert not mail.defects and not mail["Bcc"]
    parts = list(mail.iter_parts()) if html else [mail]
    if html:
        assert mail.get_content_type() == "multipart/alternative"
    assert len(parts) == (2 if html else 1)
    for part, kind, content in zip(
        parts, ["plain", "html"][: len(parts)], [message.text, html][: len(parts)], strict=True
    ):
        assert part.get_content_type() == "text/" + kind
        assert part.get_content_charset() == "utf-8"
        assert part.get_content().replace("\r\n", "\n") == content + "\n"
    assert "marker" not in repr((sender, message, result))


@pytest.mark.parametrize(
    ("scenario", "rcpt", "status", "error", "outcomes", "count"),
    [
        ("ok", (550, 250), "partial", "recipients", (("rejected", 550), ("accepted", 250)), 1),
        ("ok", (450, 550), "rejected", "recipients", (("rejected", 450), ("rejected", 550)), 0),
        ("mail", (250, 250), "rejected", "envelope", (("rejected", 553), ("rejected", 553)), 0),
        ("ok", (550, None), "failed", "envelope", (("rejected", 550), ("failed", None)), 0),
        ("ok", (421, 250), "failed", "envelope", (("rejected", 421), ("failed", None)), 0),
        ("no_prompt", (550, 250), "failed", "data", (("rejected", 550), ("failed", None)), 0),
        ("stall_prompt", (550, 250), "failed", "timeout", (("rejected", 550), ("failed", None)), 0),
        (
            "refuse_prompt",
            (550, 250),
            "rejected",
            "data",
            (("rejected", 550), ("rejected", 554)),
            0,
        ),
        ("refuse_body", (550, 250), "rejected", "data", (("rejected", 550), ("rejected", 451)), 1),
        ("drop", (550, 250), "unknown", "data", (("rejected", 550), ("unknown", None)), 1),
        ("bad_reply", (250, 250), "unknown", "data", (("unknown", None), ("unknown", None)), 1),
        ("truncate", (250, 250), "unknown", "data", (("unknown", None), ("unknown", None)), 1),
        ("stall", (250, 250), "unknown", "timeout", (("unknown", None), ("unknown", None)), 1),
    ],
)
def test_outcomes(certificates, scenario, rcpt, status, error, outcomes, count):
    cert = certificates[0]
    with smtp(cert, scenario=scenario, rcpt=rcpt) as (endpoint, capture):
        result = SmtpSender(*endpoint, ca_file=str(cert[0]), timeout=0.5).send(MESSAGE)
    assert b"AUTH" not in capture.commands
    assert len(capture.bodies) == count
    assert result == SendResult(
        status,
        tuple(RecipientResult(i, state, code) for i, (state, code) in enumerate(outcomes)),
        error,
    )
    if scenario in ("stall", "stall_prompt", "refuse_body", "refuse_prompt", "mail"):
        assert capture.closed_by_peer


@pytest.mark.parametrize(
    ("security", "scenario", "error", "attempts"),
    [
        ("tls", "early_disconnect", "connect", 0),
        ("starttls", "no_upgrade", "starttls", 0),
        ("tls", "no_auth", "authentication", 0),
        ("tls", "wrong_password", "authentication", 1),
        ("starttls", "wrong_password", "authentication", 1),
        ("tls", "bad_cert", "tls", 0),
        ("starttls", "bad_cert", "tls", 0),
    ],
)
def test_no_fallback(certificates, security, scenario, error, attempts):
    cert, other = certificates
    ca = cert[0]
    if scenario == "bad_cert":
        if security == "tls":
            ca = other[0]  # untrusted chain
        else:
            cert, ca = other, other[0]  # trusted, wrong IP
    with smtp(cert, security, scenario) as (endpoint, capture):
        sender = SmtpSender(
            *endpoint,
            security=security,
            ca_file=ca,
            username=AUTH["username"],
            password="wrong-marker",
        )
        result = sender.send(MESSAGE)
    assert result == SendResult(
        "failed", (RecipientResult(0, "failed", None), RecipientResult(1, "failed", None)), error
    )
    assert "marker" not in repr((sender, result))
    assert capture.commands.count(b"AUTH") == attempts
    assert not any(cmd.lower().startswith(b"mail") for cmd in capture.commands)
    assert not capture.bodies


def test_repeated_submissions(certificates, check_cleanup_and_secrets):
    cert = certificates[0]
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(*cert)
    scenarios = ["drop", "ok", "refuse_prompt", "ok"]
    check_cleanup_and_secrets[0] = len(scenarios)
    with socket.socket() as listener, ThreadPoolExecutor(max_workers=1) as pool:
        listener.bind(("127.0.0.1", 0))
        listener.settimeout(4)
        listener.listen()
        sender = SmtpSender(*listener.getsockname(), ca_file=cert[0])
        results = []
        for scenario in scenarios:
            capture = Capture()
            job = pool.submit(serve, listener, context, capture, "tls", scenario, (250, 250))
            results.append(sender.send(MESSAGE).status)
            job.result(timeout=5)
            assert capture.connections == 1 and capture.active == 0
            assert len(capture.bodies) == (0 if scenario == "refuse_prompt" else 1)
        assert results == ["unknown", "accepted", "rejected", "accepted"]


@pytest.mark.parametrize(
    "subject",
    [
        "  정상 제목",
        "   ",
        "안내 " + ("일정 안내 " * 16).rstrip(),
        "  Hello  알림 " * 12,
        "literal =?xyz?B? syntax",
        "상태 =?utf-8?Q?",
        "literal =?utf-8?Q?안내?=",
        "literal =?utf-8?B?café?=",
        "혼합 =?utf-8?Q?=41안내?= and =?iso-8859-1?b?été?=",
        "literal =?utf-8?Q?=41안내",
    ],
)
@pytest.mark.parametrize("security", ["tls", "starttls"])
def test_header_round_trip(certificates, subject, security):
    cert = certificates[0]
    message = replace(
        MESSAGE,
        sender="tag=?literal?Q?@example.invalid",
        recipients=("a=?tag?q?@example.invalid", "a+b!$%&'*^_~@unit.invalid"),
        subject=subject,
    )
    with smtp(cert, security) as (endpoint, capture):
        result = SmtpSender(*endpoint, security=security, ca_file=cert[0]).send(message)
    assert result.status == "accepted"
    assert capture.commands[-5:-2] == [
        f"mail from:<{message.sender}>".encode(),
        *(f"rcpt to:<{addr}>".encode() for addr in message.recipients),
    ]
    (raw,) = capture.bodies
    parsed = BytesParser(policy=policy.default).parsebytes(raw)
    assert parsed["Subject"] == subject
    assert parsed["From"].addresses[0].addr_spec == message.sender
    assert tuple(a.addr_spec for a in parsed["To"].addresses) == message.recipients


@pytest.mark.parametrize(("size", "inline"), [(359, True), (360, False), (400, False)])
def test_plain_command_length(certificates, size, inline):
    cert = certificates[0]
    with smtp(cert, scenario=f"plain-{size}") as (endpoint, capture):
        sender = SmtpSender(
            *endpoint, ca_file=cert[0], username=AUTH["username"], password="x" * size
        )
        result = sender.send(MESSAGE)
    assert result.status == "accepted"
    assert capture.inline == inline and capture.authenticated
    assert capture.responses == capture.commands.count(b"AUTH") == len(capture.bodies) == 1


@pytest.mark.parametrize(("scenario", "expected"), [("extra_plain", 1), ("extra_login", 2)])
def test_no_repeated_credentials(certificates, scenario, expected):
    cert = certificates[0]
    with smtp(cert, scenario=scenario) as (endpoint, capture):
        result = SmtpSender(*endpoint, ca_file=cert[0], **AUTH).send(MESSAGE)
    assert result.status == "failed" and result.error == "authentication"
    assert capture.authenticated and capture.responses == expected
    assert capture.commands.count(b"AUTH") == 1
    assert not capture.bodies and capture.closed_by_peer


@pytest.mark.parametrize(
    ("scenario", "status", "count"),
    [
        ("initial", "failed", 0),
        ("initial_bytes", "failed", 0),
        ("post_tls", "failed", 0),
        ("prompt-bytes", "failed", 0),
        ("prompt-lines", "failed", 0),
        ("final-exact", "partial", 1),
        ("final-bytes", "unknown", 1),
        ("final-lines", "unknown", 1),
        ("large_quit", "partial", 1),
        ("large_quit", "accepted", 1),
    ],
)
@pytest.mark.parametrize("security", ["tls", "starttls"])
def test_reply_budget(certificates, scenario, status, count, security):
    cert = certificates[0]
    rcpt = (250, 250) if status == "accepted" else (550, 250)
    with smtp(cert, security, scenario, rcpt) as (endpoint, capture):
        result = SmtpSender(*endpoint, security=security, ca_file=cert[0]).send(MESSAGE)
    assert result.status == status
    assert b"AUTH" not in capture.commands and not capture.authenticated
    if scenario in ("initial", "initial_bytes"):
        assert not capture.commands and result.error == "connect"
    assert len(capture.bodies) == count and capture.closed_by_peer
    if scenario.startswith(("prompt-", "final-")) or status == "partial":
        assert result.recipients[0] == RecipientResult(0, "rejected", 550)
    if status in ("failed", "unknown"):
        assert result.recipients[1] == RecipientResult(1, status, None)
    else:
        assert result.recipients[1] == RecipientResult(1, "accepted", 250)


def test_long_login_command(certificates):
    cert = certificates[0]
    with smtp(cert, scenario="long_login") as (endpoint, capture):
        sender = SmtpSender(
            *endpoint, ca_file=cert[0], username="x" * 400, password=AUTH["password"]
        )
        result = sender.send(MESSAGE)
    assert result.status == "accepted"
    assert not capture.inline and capture.authenticated
    assert capture.responses == 2
    assert capture.commands.count(b"AUTH") == len(capture.bodies) == 1


def test_pre_upgrade_reply_limit(certificates):
    cert = certificates[0]
    with smtp(cert, "starttls", "before_tls") as (endpoint, capture):
        result = SmtpSender(*endpoint, security="starttls", ca_file=cert[0]).send(MESSAGE)
    assert result.status == "failed" and result.error == "starttls"
    assert capture.commands == [b"ehlo [127.0.0.1]"]
    assert not capture.bodies and capture.closed_by_peer


@pytest.mark.parametrize("signal", [BrokenPipeError, ConnectionResetError])
def test_over_limit_shutdown_signal(signal, check_cleanup_and_secrets):
    check_cleanup_and_secrets[0] = 0
    conn, stream, capture = Mock(), Mock(), Capture()
    stream.readline.side_effect = signal
    send_over_limit(conn, stream, capture, b"220", "bytes")
    sent = b"".join(call.args[0] for call in conn.sendall.call_args_list)
    assert len(sent) == 65537 and sent == large_reply(b"220", "bytes")
    assert capture.closed_by_peer


@pytest.mark.parametrize("signal", [BrokenPipeError, ConnectionResetError])
def test_over_limit_write_failure_propagates(signal, check_cleanup_and_secrets):
    check_cleanup_and_secrets[0] = 0
    conn, stream, capture = Mock(), Mock(), Capture()
    conn.sendall.side_effect = [None, signal]
    with pytest.raises(signal):
        send_over_limit(conn, stream, capture, b"220", "bytes")
    stream.readline.assert_not_called()
    assert not capture.closed_by_peer


def test_over_limit_requires_disconnect(check_cleanup_and_secrets):
    check_cleanup_and_secrets[0] = 0
    conn, stream, capture = Mock(), Mock(), Capture()
    stream.readline.return_value = b"EHLO [127.0.0.1]\r\n"
    with pytest.raises(AssertionError, match="unexpected command"):
        send_over_limit(conn, stream, capture, b"220", "lines")
    stream.readline.side_effect = TimeoutError
    with pytest.raises(TimeoutError):
        send_over_limit(conn, stream, capture, b"220", "lines")
    assert not capture.closed_by_peer
