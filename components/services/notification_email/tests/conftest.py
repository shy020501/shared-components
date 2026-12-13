"""The only transport allowed in these tests is an ephemeral loopback listener."""

import socket
import subprocess
from pathlib import Path

import pytest


@pytest.fixture(autouse=True)
def loopback_only(monkeypatch):
    opened = []
    connect = socket.create_connection

    def local(address, *args, **kwargs):
        assert address[0] == "127.0.0.1"
        opened.append(address)
        return connect(address, *args, **kwargs)

    monkeypatch.setattr(socket, "create_connection", local)
    monkeypatch.setattr(socket, "getfqdn", lambda: "client.example.invalid")
    return opened


@pytest.fixture(scope="session")
def certificates(tmp_path_factory):
    directory = tmp_path_factory.mktemp("certs")

    def generate(name: str, ip: str) -> tuple[Path, Path]:
        cert, key = directory / f"{name}.crt", directory / f"{name}.key"
        subprocess.run(
            [
                "openssl",
                "req",
                "-x509",
                "-newkey",
                "rsa:2048",
                "-nodes",
                "-days",
                "1",
                "-subj",
                "/CN=mail.example.invalid",
                "-addext",
                f"subjectAltName=IP:{ip}",
                "-keyout",
                key,
                "-out",
                cert,
            ],
            check=True,
            capture_output=True,
        )
        return cert, key

    return generate("server", "127.0.0.1"), generate("other", "127.0.0.2")
