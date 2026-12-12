"""Explicit local network tests. Run with python -m pytest -q tests/loopback.py."""

import asyncio
import logging
import secrets
import socket
import threading
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import httpx
import pytest
from shared_http_client import AsyncHttpClient, HttpClient, HttpClientError


@pytest.fixture
def server(caplog):
    caplog.set_level(logging.DEBUG)
    received = threading.Event()
    disconnected = threading.Event()
    clients = []
    marker = secrets.token_hex()

    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, *args):
            pass

        def finish(self):
            super().finish()
            disconnected.set()

        def do_GET(self):
            clients.append(self.client_address)
            if self.path.startswith("/wait"):
                if self.path == "/wait-body":
                    self.send_response(200)
                    self.send_header("Content-Length", "2")
                    self.end_headers()
                    self.wfile.write(b"a")
                received.set()
                # The peer must close its socket on timeout or cancellation.
                self.connection.settimeout(5)
                self.close_connection = True
                try:
                    self.connection.recv(1)
                except OSError:
                    pass
                return
            status = 503 if self.path.startswith("/fail") else 200
            truncated = self.path.startswith("/truncated")
            self.close_connection = status == 503 or truncated
            body = marker.encode()
            try:
                self.send_response(status)
                self.send_header("Set-Cookie", "s=" + marker)
                self.send_header("Content-Length", str(len(body) + int(truncated)))
                self.end_headers()
                self.wfile.write(body)
            except OSError:
                self.close_connection = True

    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as httpd:
        httpd.daemon_threads = False
        thread = threading.Thread(target=httpd.serve_forever, args=(0.02,))
        thread.start()
        try:
            yield (
                f"http://127.0.0.1:{httpd.server_port}",
                marker,
                clients,
                received,
                disconnected,
            )
        finally:
            httpd.shutdown()
            thread.join()
    assert not any(marker in record.getMessage() for record in caplog.get_records("call"))


def assert_clean(error, marker, expected):
    assert error.args == expected
    assert error.__context__ is error.__cause__ is None
    assert marker not in "".join(traceback.format_exception(error))


@pytest.mark.parametrize("mode", ["normal", "status", "timeout"])
def test_sync(server, mode):
    url, marker, clients, received, disconnected = server
    client = HttpClient(timeout=0.25, max_attempts=2, headers={"Authorization": marker})
    options = {"headers": {"Cookie": marker}, "params": {"q": marker}}
    if mode == "normal":
        with client:
            for _ in range(2):
                assert client.request("GET", url, **options).text == marker
        assert len(clients) == 2 and clients[0] == clients[1]
    else:
        path = "/wait" if mode == "timeout" else "/fail"
        with pytest.raises(HttpClientError) as caught, client:
            client.request("GET", url + path, **options)
        if mode == "timeout":
            assert received.is_set() and len(clients) == 1
            assert_clean(caught.value, marker, ("timeout", None, 1))
        else:
            assert len(clients) == 2
            assert_clean(caught.value, marker, ("status", 503, 2))
    assert disconnected.wait(2)
    client.close()
    with pytest.raises(RuntimeError, match="closed"):
        client.request("GET", url)


@pytest.mark.parametrize("mode", ["normal", "status", "timeout", "cancel"])
def test_async(server, mode):
    url, marker, clients, received, disconnected = server

    async def run():
        client = AsyncHttpClient(
            timeout=0.25 if mode == "timeout" else 3,
            max_attempts=2,
            headers={"Authorization": marker},
        )
        options = {"headers": {"Cookie": marker}, "params": {"q": marker}}
        if mode == "normal":
            async with client:
                for _ in range(2):
                    assert (await client.request("GET", url, **options)).text == marker
            assert len(clients) == 2 and clients[0] == clients[1]
        elif mode == "cancel":
            with pytest.raises(asyncio.CancelledError):
                async with client:
                    task = asyncio.create_task(client.request("GET", url + "/wait", **options))
                    assert await asyncio.to_thread(received.wait, 2)
                    assert not task.done()
                    task.cancel()
                    await asyncio.wait_for(task, 1)
            assert len(clients) == 1
        else:
            path = "/wait" if mode == "timeout" else "/fail"
            with pytest.raises(HttpClientError) as caught:
                async with client:
                    await client.request("GET", url + path, **options)
            if mode == "timeout":
                assert received.is_set() and len(clients) == 1
                assert_clean(caught.value, marker, ("timeout", None, 1))
            else:
                assert len(clients) == 2
                assert_clean(caught.value, marker, ("status", 503, 2))
        assert await asyncio.to_thread(disconnected.wait, 2)
        await client.aclose()
        with pytest.raises(RuntimeError, match="closed"):
            await client.request("GET", url)

    asyncio.run(run())


@pytest.mark.parametrize("asynchronous", [False, True])
def test_no_nested_connect_retries(asynchronous, caplog):
    caplog.set_level(logging.DEBUG, logger="httpcore.connection")
    # Hold an unused port without listening on it.
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        url = f"http://127.0.0.1:{sock.getsockname()[1]}"

        async def run():
            async with AsyncHttpClient(
                timeout=2, max_attempts=2, transport=httpx.AsyncHTTPTransport(retries=2)
            ) as client:
                await client.request("GET", url)

        with pytest.raises(HttpClientError) as caught:
            if asynchronous:
                asyncio.run(run())
            else:
                with HttpClient(
                    timeout=2, max_attempts=2, transport=httpx.HTTPTransport(retries=2)
                ) as client:
                    client.request("GET", url)

    assert caught.value.args == ("transport", None, 2)
    assert (
        sum("connect_tcp.started" in record.message for record in caplog.get_records("call")) == 2
    )


def test_large_timeout(server):
    url, marker, *_ = server
    with HttpClient(timeout=1e20) as client:
        response = client.request("GET", url)
        assert response.text == marker
        assert response.elapsed.total_seconds() >= 0

    async def run():
        async with AsyncHttpClient(timeout=1e20) as client:
            response = await client.request("GET", url)
            assert response.text == marker
            assert response.elapsed.total_seconds() >= 0

    asyncio.run(run())


@pytest.mark.parametrize("path", ["/", "/fail", "/truncated", "/wait", "/wait-body"])
def test_cancel_during_response_close_releases_only_slot(server, path):
    url, marker, clients, _, disconnected = server

    async def run():
        closing = asyncio.Event()
        release = asyncio.Event()
        finished = asyncio.Event()

        class ObservedTransport(httpx.AsyncHTTPTransport):
            async def handle_async_request(self, request):
                original = request.extensions["trace"]

                async def observe(event, info):
                    await original(event, info)
                    if event.endswith(".response_closed.started"):
                        closing.set()
                        await release.wait()
                    if event.endswith(".response_closed.complete"):
                        finished.set()

                request.extensions["trace"] = observe
                return await super().handle_async_request(request)

        transport = ObservedTransport(limits=httpx.Limits(max_connections=1))
        async with AsyncHttpClient(timeout=0.3, transport=transport) as client:
            task = asyncio.create_task(client.request("GET", url + path))
            await asyncio.wait_for(closing.wait(), 2)
            task.cancel()
            await asyncio.sleep(0)
            task.cancel()
            await asyncio.sleep(0)
            release.set()
            with pytest.raises(asyncio.CancelledError):
                await asyncio.wait_for(task, 2)
            assert finished.is_set()
            response = await client.request("GET", url)
            assert response.text == marker
            assert response.elapsed.total_seconds() >= 0
            assert len(clients) == 2
        assert await asyncio.to_thread(disconnected.wait, 2)

    asyncio.run(run())


@pytest.mark.parametrize("path", ["/wait", "/wait-body"])
@pytest.mark.parametrize("repeated", [False, True])
def test_cancel_during_io_releases_only_slot(server, path, repeated):
    url, marker, clients, received, disconnected = server

    async def run():
        transport = httpx.AsyncHTTPTransport(limits=httpx.Limits(max_connections=1))
        async with AsyncHttpClient(timeout=1, transport=transport) as client:

            async def caller():
                with pytest.raises(asyncio.CancelledError, match="first"):
                    await client.request("GET", url + path)

            task = asyncio.create_task(caller())
            assert await asyncio.to_thread(received.wait, 2)
            task.cancel("first")
            if repeated:
                await asyncio.sleep(0)
                task.cancel("second")
            await asyncio.wait_for(task, 2)
            assert await asyncio.to_thread(disconnected.wait, 2)
            for _ in range(2):
                assert (await client.request("GET", url + "/next")).text == marker
            assert len(clients) == 3

    asyncio.run(run())
