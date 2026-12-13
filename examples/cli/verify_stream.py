"""Stream a loopback download into a disposable file using the installed HTTP client."""

from hashlib import sha256
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from tempfile import NamedTemporaryFile, TemporaryDirectory
from threading import Event, Thread

from shared_http_client import HttpClient, HttpClientError

BLOCK = 64 * 1024
SIZE = 32 * 1024 * 1024


def download(client, url, directory, limit, first_write):
    with NamedTemporaryFile(dir=directory) as output:
        with client.stream("GET", url, max_response_bytes=limit) as response:
            for chunk in response.body:
                output.write(chunk)
                if not first_write.is_set():
                    output.flush()
                    first_write.set()

        size = output.tell()
        output.seek(0)
        digest = sha256()
        while block := output.read(BLOCK):
            digest.update(block)
        return size, digest.hexdigest()


def main():
    if not __debug__:
        raise RuntimeError("Verification requires assertions")
    first_write = Event()
    requests = []
    sent = sha256()

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_GET(self):
            requests.append(self.path)
            self.send_response(200)
            self.send_header("Content-Length", str(SIZE if self.path == "/file" else BLOCK + 1))
            self.end_headers()
            self.wfile.write(bytes(BLOCK))
            # A buffered consumer cannot acknowledge the first write before EOF.
            if not first_write.wait(5) or self.path == "/cut":
                return
            if self.path == "/overflow":
                self.wfile.write(b"x")
                return
            sent.update(bytes(BLOCK))
            for index in range(1, SIZE // BLOCK):
                block = bytes([index % 256]) * BLOCK
                sent.update(block)
                self.wfile.write(block)

    with HTTPServer(("127.0.0.1", 0), Handler) as server, TemporaryDirectory() as directory:
        base = f"http://127.0.0.1:{server.server_port}"
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            with HttpClient(timeout=10) as client:
                size, digest = download(client, base + "/file", directory, SIZE, first_write)
                assert size == SIZE and digest == sent.hexdigest()
                assert not any(Path(directory).iterdir())
                for path, kind in (("/cut", "transport"), ("/overflow", "too_large")):
                    first_write.clear()
                    try:
                        download(client, base + path, directory, BLOCK, first_write)
                    except HttpClientError as error:
                        assert (error.kind, error.status, error.attempts) == (kind, 200, 1)
                    else:
                        raise AssertionError("Incomplete or oversized file accepted")
                    assert first_write.is_set() and not any(Path(directory).iterdir())
        finally:
            server.shutdown()
            thread.join()
    assert requests == ["/file", "/cut", "/overflow"]
    print(f"Stream passed: {size} bytes, SHA-256 {digest}, 3 GETs, no partial files")


if __name__ == "__main__":
    main()
