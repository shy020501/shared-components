"""Disposable HTTPS and scripted SMTP peers for the isolated acceptance test."""

import asyncio
import base64
import secrets
import socket
import ssl
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from ipaddress import IPv4Address

import httpx
import uvicorn
from admin import application, database
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from shared_notification_email import SmtpSender
from sqlalchemy import URL

HOST = "127.0.0.1"


def require_isolation():
    if not __debug__ or {name for _, name in socket.if_nameindex()} != {"lo"}:
        raise RuntimeError("Run with assertions in a loopback-only network namespace")


def certificate(folder):
    key = ec.generate_private_key(ec.SECP256R1())
    name = x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME, HOST)])
    now = datetime.now(timezone.utc)
    cert = (
        x509.CertificateBuilder()
        .subject_name(name)
        .issuer_name(name)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - timedelta(minutes=1))
        .not_valid_after(now + timedelta(hours=1))
        .add_extension(x509.SubjectAlternativeName([x509.IPAddress(IPv4Address(HOST))]), False)
        .sign(key, hashes.SHA256())
    )
    pem, private = folder / "cert.pem", folder / "key.pem"
    pem.write_bytes(cert.public_bytes(serialization.Encoding.PEM))
    private.touch(mode=0o600)
    private.write_bytes(
        key.private_bytes(
            serialization.Encoding.PEM,
            serialization.PrivateFormat.PKCS8,
            serialization.NoEncryption(),
        )
    )
    return pem, private


@asynccontextmanager
async def https(folder, keys, sender, **options):
    require_isolation()
    pem, private = keys
    url = URL.create("sqlite+aiosqlite", database=str(folder / "test.db"))
    async with database(url) as engine:
        with socket.socket() as listener:
            listener.bind((HOST, 0))
            origin = f"https://{HOST}:{listener.getsockname()[1]}"
            app = application(engine, origin, sender, **options)
            config = uvicorn.Config(
                app,
                ssl_certfile=str(pem),
                ssl_keyfile=str(private),
                log_config=None,
                access_log=False,
                proxy_headers=False,
                ws="none",
            )
            server = uvicorn.Server(config)
            task = asyncio.create_task(server.serve(sockets=[listener]))
            try:
                async with asyncio.timeout(10):
                    while not server.started:
                        if task.done():
                            raise RuntimeError("HTTPS startup failed")
                        await asyncio.sleep(0.01)

                def client():
                    return httpx.AsyncClient(
                        base_url=origin,
                        headers={"Origin": origin},
                        trust_env=False,
                        verify=ssl.create_default_context(cafile=pem),
                        timeout=10,
                    )

                yield engine, client
            finally:
                server.should_exit = True
                await task
            assert not server.server_state.connections
            assert not server.server_state.tasks


class Mailbox:
    """A scripted peer with no relay. Each session must close after one envelope."""

    def __init__(self, security, keys):
        self.security = security
        self.pem, private = keys
        self.context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        self.context.load_cert_chain(self.pem, private)
        self.password = secrets.token_urlsafe()
        self.sessions = []
        self.connections = set()
        self.accepted = []
        self.bodies = []
        self.case = "accepted"

    @asynccontextmanager
    async def listen(self):
        require_isolation()

        def connected(reader, writer):
            self.connections.add(writer)
            self.sessions.append(asyncio.create_task(self.session(reader, writer)))

        server = await asyncio.start_server(
            connected, HOST, 0, ssl=self.context if self.security == "tls" else None
        )
        async with server:
            self.port = server.sockets[0].getsockname()[1]
            try:
                yield SmtpSender(
                    HOST,
                    self.port,
                    security=self.security,
                    ca_file=self.pem,
                    timeout=5,
                    username="test",
                    password=self.password,
                )
            finally:
                server.close()
                for writer in self.connections:
                    writer.close()
                try:
                    await asyncio.gather(*self.sessions)
                except BaseException:
                    # A failed session must not leave its peers running.
                    await asyncio.gather(*self.sessions, return_exceptions=True)
                    raise
        assert not server.sockets

    async def session(self, reader, writer):
        try:
            async with asyncio.timeout(10):
                await self.dialogue(reader, writer)
        finally:
            writer.close()
            try:
                await writer.wait_closed()
            finally:
                self.connections.discard(writer)

    async def dialogue(self, reader, writer):
        async def reply(line):
            writer.write(line + b"\r\n")
            await writer.drain()

        async def expect(line):
            assert (await reader.readline()).lower() == line.lower() + b"\r\n"

        await reply(b"220 test.invalid")
        if self.security == "starttls":
            await expect(b"EHLO [127.0.0.1]")
            await reply(b"250-test.invalid\r\n250 STARTTLS")
            await expect(b"STARTTLS")
            await reply(b"220 ready")
            await writer.start_tls(self.context)
        assert writer.get_extra_info("ssl_object")
        await expect(b"EHLO [127.0.0.1]")
        await reply(b"250-test.invalid\r\n250 AUTH PLAIN")
        secret = base64.b64encode(b"\x00test\x00" + self.password.encode())
        assert await reader.readline() == b"AUTH PLAIN " + secret + b"\r\n"
        if self.case == "failed":
            await reply(b"535 private-reply")
            assert await reader.read() == b""
            return
        await reply(b"235 OK")
        await expect(b"MAIL FROM:<admin@example.invalid>")
        await reply(b"250 OK")
        for index, recipient in enumerate((b"owner", b"audit")):
            await expect(b"RCPT TO:<" + recipient + b"@example.invalid>")
            refused = self.case == "refused" or (index == 0 and self.case in {"partial", "lost"})
            await reply(b"550 private-reply" if refused else b"250 OK")
        if self.case == "refused":
            assert await reader.read() == b""
            return
        await expect(b"DATA")
        await reply(b"354 go")
        self.bodies.append(await reader.readuntil(b"\r\n.\r\n"))
        if self.case == "rejected":
            await reply(b"554 private-reply")
        else:
            self.accepted.append(self.case)
            if self.case == "lost":
                return
            await reply(b"250 OK")
            await expect(b"QUIT")
            await reply(b"221 bye")
        assert await reader.read() == b""
