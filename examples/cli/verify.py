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


def check(port, item, marker, exit_code, body, fields):
    proc = subprocess.run(
        [sys.executable, "-I", "-B", CLI],
        env={"INVENTORY_PORT": str(port), "INVENTORY_ITEM": str(item)},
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
        "/items/6": (200, None),
        "/items/999999": (200, {"item": 999999, "count": 0}),
    }

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_GET(self):
            requests.append(self.path)
            if self.path == "/items/5":
                return  # Close the connection before sending a status line.
            status, payload = responses[self.path]
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("X-Private", marker)
            self.end_headers()
            body = json.dumps(payload) if payload is not None else "{" + marker
            self.wfile.write(body.encode())

    with HTTPServer(("127.0.0.1", 0), Handler) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            port = server.server_port
            check(port, 1, marker, 0, {"item": 1, "count": count}, {"item": 1})
            check(port, 999999, marker, 0, {"item": 999999, "count": 0}, {"item": 999999})
            for item in (2, 5):
                check(
                    port,
                    item,
                    marker,
                    1,
                    {"error": {"code": "lookup_failed", "message": "Inventory lookup failed."}},
                    {"status": 502, "code": "lookup_failed"},
                )
            for item in (3, 4, 6):
                check(
                    port,
                    item,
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
            for bad_port, bad_item in (
                (port, marker),
                (port, 0),
                (port, 1000000),
                (0, 1),
                (65536, 1),
            ):
                check(
                    bad_port,
                    bad_item,
                    marker,
                    2,
                    {"error": {"code": "invalid_settings", "message": "Check inventory settings."}},
                    {"status": 400, "code": "invalid_settings"},
                )
        finally:
            server.shutdown()
            thread.join()
    assert requests == [f"/items/{i}" for i in (1, 999999, 2, 5, 3, 4, 6)]
    print("CLI passed: 7 local GETs, 5 rejected settings, JSON output and logs, exit codes 0/1/2")


if __name__ == "__main__":
    main()
