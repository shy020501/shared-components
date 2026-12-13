"""Run each mode separately with pytest -s for independent peak RSS readings."""

import asyncio
import hashlib
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from time import monotonic

import pytest
from shared_http_client import AsyncHttpClient, HttpClient

COUNT = 1024
SIZE = 65536


def peak_mib():
    if sys.platform.startswith("linux"):
        import resource

        return resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024
    return None


@pytest.mark.parametrize("mode", ["sync", "async"])
def test_transfer(mode):
    uploaded = threading.Event()
    downloaded = threading.Event()
    sent = hashlib.sha256()
    server_read = hashlib.sha256()
    server_sent = hashlib.sha256()
    received = hashlib.sha256()
    times = {}
    addresses = []
    chunks = 0

    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, *args):
            pass

        def do_POST(self):
            addresses.append(self.client_address)
            self.connection.settimeout(10)
            assert self.headers["Transfer-Encoding"] == "chunked"
            assert "Content-Length" not in self.headers
            for i in range(COUNT):
                size = int(self.rfile.readline(), 16)
                assert size == SIZE
                server_read.update(self.rfile.read(size))
                assert self.rfile.read(2) == b"\r\n"
                if i == 0:
                    times["server_first"] = monotonic()
                    uploaded.set()
            assert self.rfile.read(5) == b"0\r\n\r\n"
            self.send_response(201)
            self.send_header("Transfer-Encoding", "chunked")
            self.end_headers()
            for i in range(COUNT):
                part = bytes([255 - i % 256]) * SIZE
                server_sent.update(part)
                self.wfile.write(b"%x\r\n" % SIZE + part + b"\r\n")
                if i == 0:
                    assert downloaded.wait(5)
            times["server_last"] = monotonic()
            self.wfile.write(b"0\r\n\r\n")

    def generate():
        for i in range(COUNT):
            part = bytes([i % 256]) * SIZE
            sent.update(part)
            yield part
            if i == 0:
                assert uploaded.wait(5)
        times["source_last"] = monotonic()

    def consume(part):
        nonlocal chunks
        if not chunks:
            times["client_first"] = monotonic()
            downloaded.set()
        chunks += 1
        received.update(part)

    async def run():
        async def source():
            for part in generate():
                yield part

        async with AsyncHttpClient(timeout=10) as client:
            async with client.stream("POST", url, content=source(), max_response_bytes=limit) as r:
                assert r.status_code == 201 and "content-length" not in r.headers
                async for part in r.body:
                    consume(part)

    limit = COUNT * SIZE
    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        server.daemon_threads = False
        thread = threading.Thread(target=server.serve_forever, args=(0.02,))
        thread.start()
        url = f"http://127.0.0.1:{server.server_port}/"
        before = peak_mib()
        start = monotonic()
        try:
            if mode == "async":
                asyncio.run(run())
            else:
                with HttpClient(timeout=10) as client:
                    with client.stream(
                        "POST", url, content=generate(), max_response_bytes=limit
                    ) as r:
                        assert r.status_code == 201 and "content-length" not in r.headers
                        for part in r.body:
                            consume(part)
        finally:
            server.shutdown()
            thread.join()
    after = peak_mib()
    print(mode, "MiB RSS", before, after, "chunks", COUNT, chunks)
    print(
        sent.hexdigest(), received.hexdigest(), {k: round(v - start, 4) for k, v in times.items()}
    )
    assert len(addresses) == 1 and chunks > 1
    assert (
        times["server_first"] < times["source_last"] < times["client_first"] < times["server_last"]
    )
    assert sent.digest() == server_read.digest() and server_sent.digest() == received.digest()
    if before is not None:
        assert after - before < 32
