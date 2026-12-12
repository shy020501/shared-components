"""Exercise the installed CLI against a disposable loopback HTTP service."""

import json
import os
import secrets
import subprocess
import sys
from datetime import datetime, timedelta
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from threading import Thread

CLI = Path(__file__).with_name("main.py")


def settings(port=None, item=None):
    env = {}
    if port is not None:
        env["INVENTORY_PORT"] = str(port)
    if item is not None:
        env["INVENTORY_ITEM"] = str(item)
    return env


def check(env, marker, exit_code, body, fields):
    proc = subprocess.run(
        [sys.executable, "-I", "-B", CLI],
        env=env,
        capture_output=True,
        timeout=15,
    )
    for stream in (proc.stdout, proc.stderr):
        if marker.encode() in stream or len(stream.splitlines()) != 1 or not stream.endswith(b"\n"):
            raise AssertionError("Unexpected output or private data in CLI results")
    assert proc.returncode == exit_code
    assert json.loads(proc.stdout) == body
    record = json.loads(proc.stderr)
    assert datetime.fromisoformat(record.pop("timestamp")).utcoffset() == timedelta(0)
    assert record == {
        "name": "inventory",
        "level": "ERROR" if exit_code else "INFO",
        "event": "lookup_failed" if exit_code else "lookup_succeeded",
        "fields": fields,
    }


def main():
    if not __debug__:
        raise RuntimeError("Verification requires assertions")
    if hasattr(os, "getuid"):
        print(f"Python {sys.version.split()[0]} uid={os.getuid()} gid={os.getgid()}")
    marker = secrets.token_hex(24)
    count = secrets.randbelow(999999) + 1
    requests = []
    responses = {
        "/items/1": (200, {"item": 1, "count": count, "token": marker}),
        "/items/2": (503, {"detail": marker}),
        "/items/3": (200, {"item": 3, "count": marker}),
        "/items/4": (200, {"item": 5, "count": 0}),
        "/items/6": (200, b"{" + marker.encode()),
        "/items/7": (200, b'{"item":7,"count":1,"extra":NaN}'),
        "/items/8": (200, b'{"item":8,"count":1,"extra":[Infinity]}'),
        "/items/9": (200, b'{"item":9,"count":1,"extra":{"n":-Infinity}}'),
        "/items/10": (200, b"[" * 2000 + b"]" * 2000),
        "/items/11": (302, {}),
        "/items/12": (200, b'{"item":12,"count":1,"extra":"\xff"}'),
        "/items/999999": (200, {"item": 999999, "count": 0, "extra": ["NaN", "Infinity", 4.2]}),
    }

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_GET(self):
            if self.path not in responses and self.path != "/items/5":
                requests.append(None)
                self.send_error(404)
                return
            requests.append(self.path)
            if self.path == "/items/5":
                return  # Close the connection before sending a status line.
            status, payload = responses[self.path]
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("X-Private", marker)
            if status == 302:
                self.send_header("Location", "/items/1")
            self.end_headers()
            body = payload if isinstance(payload, bytes) else json.dumps(payload).encode()
            self.wfile.write(body)

    with HTTPServer(("127.0.0.1", 0), Handler) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            port = server.server_port
            check(settings(port, 1), marker, 0, {"item": 1, "count": count}, {"item": 1})
            check(settings(port, 999999), marker, 0, {"item": 999999, "count": 0}, {"item": 999999})
            for item in (2, 5, 11):
                check(
                    settings(port, item),
                    marker,
                    1,
                    {"error": {"code": "lookup_failed", "message": "Inventory lookup failed."}},
                    {"status": 502, "code": "lookup_failed"},
                )
            for item in (3, 4, 6, 7, 8, 9, 10, 12):
                check(
                    settings(port, item),
                    marker,
                    1,
                    {
                        "error": {
                            "code": "invalid_response",
                            "message": "Invalid inventory response.",
                        }
                    },
                    {"status": 502, "code": "invalid_response"},
                )
            for env in (
                settings(port, marker),
                settings(port, 0),
                settings(port, 1000000),
                settings(0, 1),
                settings(65536, 1),
                settings(port=port),
                settings(item=1),
                settings(port, 1) | {"INVENTORY_UNKNOWN": marker},
            ):
                check(
                    env,
                    marker,
                    2,
                    {"error": {"code": "invalid_settings", "message": "Check inventory settings."}},
                    {"status": 400, "code": "invalid_settings"},
                )
        finally:
            server.shutdown()
            thread.join()
    assert requests == [f"/items/{i}" for i in (1, 999999, 2, 5, 11, 3, 4, 6, 7, 8, 9, 10, 12)]
    print(
        "CLI passed: 13 local GETs, 8 rejected settings, JSON output and logs, exit codes 0/1/2",
        flush=True,
    )
    subprocess.run(
        [sys.executable, "-I", "-B", CLI.with_name("verify_stream.py")], check=True, timeout=60
    )


if __name__ == "__main__":
    main()
