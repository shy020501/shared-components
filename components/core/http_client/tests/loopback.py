"""Explicit local network tests. Run with python -m pytest -q tests/loopback.py."""

import asyncio
import gzip
import logging
import secrets
import socket
import tempfile
import threading
import traceback
from contextvars import ContextVar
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
            if self.headers.get("Transfer-Encoding") == "chunked":
                self.connection.settimeout(4)
                while True:
                    line = self.rfile.readline()
                    if not line:
                        self.close_connection = True
                        return
                    size = int(line, 16)
                    if (
                        self.rfile.read(size) != marker.encode()[:size]
                        or self.rfile.read(2) != b"\r\n"
                    ):
                        self.close_connection = True
                        return
                    if not size:
                        break
                    received.set()
            if self.path == "/gzip-fixed":
                wire = gzip.compress(marker.encode() * 32)
                self.send_response(200)
                self.send_header("Content-Encoding", "gzip")
                self.send_header("Content-Length", str(len(wire)))
                self.end_headers()
                self.wfile.write(wire)
                return
            if self.path == "/gzip":
                wire = gzip.compress(marker.encode())
                self.send_response(200)
                self.send_header("Content-Encoding", "gzip")
                self.send_header("Transfer-Encoding", "chunked")
                self.end_headers()
                for part in (wire[:3], wire[3:]):
                    self.wfile.write(b"%x\r\n" % len(part) + part + b"\r\n")
                self.wfile.write(b"0\r\n\r\n")
                return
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

        do_POST = do_GET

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


def observed_transport(closing, release, finished):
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

    return ObservedTransport(limits=httpx.Limits(max_connections=1))


@pytest.mark.parametrize("path", ["/", "/fail", "/truncated", "/wait", "/wait-body"])
def test_cancel_during_response_close_releases_only_slot(server, path):
    url, marker, clients, _, disconnected = server

    async def run():
        closing = asyncio.Event()
        release = asyncio.Event()
        finished = asyncio.Event()

        transport = observed_transport(closing, release, finished)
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


@pytest.mark.parametrize("asynchronous", [False, True])
@pytest.mark.parametrize("mode", ["early", "caller", "truncated", "limit", "upload", "status"])
def test_stream_single_slot(server, asynchronous, mode):
    url, marker, clients, received, _ = server
    path = {
        "truncated": "/truncated",
        "status": "/fail",
        "limit": "/gzip",
        "upload": "/upload",
    }.get(mode, "/wait-body")
    limit = 1 if mode == "limit" else None
    limits = httpx.Limits(max_connections=1)
    closed = []

    def upload():
        try:
            yield marker.encode()
            if mode == "upload":
                assert received.wait(2)
                raise ValueError(marker)
        finally:
            closed.append(True)

    def consume(chunk):
        assert chunk
        if mode == "caller":
            raise LookupError("local")
        return mode == "early"

    def check(exc):
        if isinstance(exc, LookupError):
            assert mode == "caller" and str(exc) == "local"
            return
        expected = {
            "truncated": ("transport", 200, 1),
            "limit": ("too_large", 200, 1),
            "upload": ("transport", None, 1),
            "status": ("status", 503, 1),
        }
        assert_clean(exc, marker, expected[mode])

    async def run():
        async def source():
            for part in upload():
                yield part

        transport = httpx.AsyncHTTPTransport(limits=limits)
        async with AsyncHttpClient(timeout=3, max_attempts=3, transport=transport) as client:
            try:
                async with client.stream(
                    "GET",
                    url + path,
                    max_response_bytes=limit,
                    content=source() if mode in ("upload", "status") else None,
                ) as response:
                    async for chunk in response.body:
                        if consume(chunk):
                            break
                assert mode == "early"
                assert await anext(response.body, None) is None
            except (HttpClientError, LookupError) as exc:
                check(exc)
            for n in (0, 1):
                result = await client.request(
                    "GET", url + "/gzip", max_response_bytes=len(marker) + n
                )
                assert result.text == marker and result.headers["content-encoding"] == "gzip"

    if asynchronous:
        asyncio.run(run())
    else:
        transport = httpx.HTTPTransport(limits=limits)
        with HttpClient(timeout=3, max_attempts=3, transport=transport) as client:
            try:
                with client.stream(
                    "GET",
                    url + path,
                    max_response_bytes=limit,
                    content=upload() if mode in ("upload", "status") else None,
                ) as response:
                    for chunk in response.body:
                        if consume(chunk):
                            break
                assert mode == "early"
                assert next(response.body, None) is None
            except (HttpClientError, LookupError) as exc:
                check(exc)
            for n in (0, 1):
                result = client.request("GET", url + "/gzip", max_response_bytes=len(marker) + n)
                assert result.text == marker and result.headers["content-encoding"] == "gzip"

    assert len(clients) == 3 and clients[1] == clients[2]
    assert closed == ([True] if mode in ("upload", "status") else [])


@pytest.mark.parametrize("mode", ["upload", "read", "consumer"])
def test_cancel_stream(server, mode):
    url, marker, clients, received, disconnected = server

    async def run():
        ready = asyncio.Event()
        closed = asyncio.Event()
        transport = httpx.AsyncHTTPTransport(limits=httpx.Limits(max_connections=1))

        async def source():
            try:
                yield marker.encode()
                await asyncio.Event().wait()
            finally:
                await asyncio.sleep(0)
                closed.set()

        async def caller(client):
            with pytest.raises(asyncio.CancelledError, match="first"):
                async with client.stream(
                    "GET", url + "/wait-body", content=source() if mode == "upload" else None
                ) as response:
                    assert await anext(response.body) == b"a"
                    ready.set()
                    if mode == "consumer":
                        await asyncio.Event().wait()
                    await anext(response.body)

        async with AsyncHttpClient(timeout=3, max_attempts=3, transport=transport) as client:
            task = asyncio.create_task(caller(client))
            if mode == "upload":
                assert await asyncio.to_thread(received.wait, 2)
            else:
                await asyncio.wait_for(ready.wait(), 2)
            task.cancel("first")
            await asyncio.sleep(0)
            task.cancel("second")
            await asyncio.wait_for(task, 2)
            assert mode != "upload" or closed.is_set()
            assert await asyncio.to_thread(disconnected.wait, 2)
            assert (await client.request("GET", url)).text == marker
            assert len(clients) == 2

    asyncio.run(run())


@pytest.mark.parametrize("stream", [False, True])
@pytest.mark.parametrize("kind", ["awaitable", "task"])
@pytest.mark.parametrize("mode", ["success", "failure", "cancel"])
def test_upload_awaits_close(server, stream, kind, mode):
    url, marker, clients, received, _ = server

    async def run(file):
        closing = asyncio.Event()
        release = asyncio.Event()
        calls = []

        async def close():
            closing.set()
            await release.wait()
            file.close()

        class Close:
            def __await__(self):
                return close().__await__()

        class Upload:
            def __aiter__(self):
                return self

            async def __anext__(self):
                data = file.read()
                if data:
                    return data
                if mode == "cancel":
                    await asyncio.Event().wait()
                if mode == "failure":
                    assert await asyncio.to_thread(received.wait, 2)
                    raise OSError(marker)
                raise StopAsyncIteration

            def aclose(self):
                calls.append(True)
                return Close() if kind == "awaitable" else asyncio.create_task(close())

        async def post():
            if stream:
                async with client.stream("POST", url, content=Upload()) as result:
                    assert result.status_code == 200
                    assert b"".join([part async for part in result.body]) == marker.encode()
            else:
                assert (await client.request("POST", url, content=Upload())).text == marker

        async def caller():
            if mode == "cancel":
                with pytest.raises(asyncio.CancelledError, match="first"):
                    await post()
            elif mode == "failure":
                with pytest.raises(HttpClientError) as caught:
                    await post()
                assert_clean(caught.value, marker, ("transport", None, 1))
            else:
                await post()
            assert file.closed and calls == [True]

        transport = httpx.AsyncHTTPTransport(limits=httpx.Limits(max_connections=1))
        async with AsyncHttpClient(timeout=3, transport=transport) as client:
            task = asyncio.create_task(caller())
            try:
                assert await asyncio.to_thread(received.wait, 2)
                if mode == "cancel":
                    task.cancel("first")
                await asyncio.wait_for(closing.wait(), 2)
                if mode == "cancel":
                    task.cancel("second")
                    await asyncio.sleep(0)
                assert not task.done()
            finally:
                release.set()
                await asyncio.wait_for(task, 2)
            assert (await client.request("GET", url)).text == marker
            assert len(clients) == 2

    with tempfile.TemporaryFile() as file:
        file.write(marker.encode())
        file.seek(0)
        asyncio.run(run(file))


@pytest.mark.parametrize("mode", ["write_error", "cancel"])
def test_interrupt_after_upload_chunk_releases_context_and_slot(server, mode):
    url, marker, clients, received, disconnected = server
    context = ContextVar("upload")

    async def run():
        released = asyncio.Event()
        interrupted = asyncio.Event()

        async def upload():
            token = context.set(marker)
            try:
                yield marker.encode()
                pytest.fail("upload resumed after interruption")
            finally:
                await asyncio.sleep(0)
                context.reset(token)
                released.set()

        class Transport(httpx.AsyncHTTPTransport):
            async def handle_async_request(self, request):
                if request.method == "POST":
                    original = request.stream

                    class PartialWrite(httpx.AsyncByteStream):
                        async def __aiter__(self):
                            iterator = aiter(original)
                            yield await anext(iterator)
                            assert await asyncio.to_thread(received.wait, 2)
                            interrupted.set()
                            if mode == "cancel":
                                await asyncio.Event().wait()
                            raise httpx.WriteError(marker)

                    request.stream = PartialWrite()
                return await super().handle_async_request(request)

        transport = Transport(limits=httpx.Limits(max_connections=1))
        async with AsyncHttpClient(timeout=3, transport=transport) as client:

            async def post():
                if mode == "cancel":
                    with pytest.raises(asyncio.CancelledError, match="first"):
                        await client.request("POST", url, content=upload())
                else:
                    with pytest.raises(HttpClientError) as caught:
                        await client.request("POST", url, content=upload())
                    assert_clean(caught.value, marker, ("transport", None, 1))
                assert released.is_set()

            task = asyncio.create_task(post())
            await asyncio.wait_for(interrupted.wait(), 2)
            if mode == "cancel":
                task.cancel("first")
                await asyncio.sleep(0)
                task.cancel("second")
            await asyncio.wait_for(task, 2)
            assert await asyncio.to_thread(disconnected.wait, 2)
            assert (await client.request("GET", url)).text == marker
            assert len(clients) == 2

    asyncio.run(run())


@pytest.mark.parametrize("asynchronous", [False, True])
@pytest.mark.parametrize("delta", [-1, 0, 1])
def test_edited_stream_headers_do_not_change_decoding(server, asynchronous, delta):
    url, marker, clients, *_ = server
    expected = marker.encode() * 32
    limit = len(expected) + delta
    seen = bytearray()

    def prepare_relay(headers):
        assert headers.pop("Content-Encoding") == "gzip"
        assert int(headers.pop("Content-Length")) < limit

    async def run():
        async with AsyncHttpClient(timeout=2) as client:
            async with client.stream("GET", url + "/gzip-fixed", max_response_bytes=limit) as r:
                prepare_relay(r.headers)
                async for part in r.body:
                    seen.extend(part)

    try:
        if asynchronous:
            asyncio.run(run())
        else:
            with HttpClient(timeout=2) as client:
                with client.stream("GET", url + "/gzip-fixed", max_response_bytes=limit) as r:
                    prepare_relay(r.headers)
                    for part in r.body:
                        seen.extend(part)
    except HttpClientError as exc:
        assert delta < 0 and len(seen) <= limit and expected.startswith(seen)
        assert_clean(exc, marker, ("too_large", 200, 1))
    else:
        assert delta >= 0 and seen == expected
    assert len(clients) == 1


@pytest.mark.parametrize("mode", ["timeout", "cancel"])
@pytest.mark.parametrize("repeated", [False, True])
def test_owner_cancel_after_handled_read_interruption(server, mode, repeated):
    url, marker, clients, _, disconnected = server

    async def run():
        closing = asyncio.Event()
        release = asyncio.Event()
        finished = asyncio.Event()

        async def owner():
            with pytest.raises(asyncio.CancelledError, match="outer-first"):
                async with client.stream("GET", url + "/wait-body") as response:
                    assert await anext(response.body) == b"a"
                    if mode == "timeout":
                        with pytest.raises(asyncio.TimeoutError):
                            await asyncio.wait_for(anext(response.body), 0.05)
                    else:
                        read = asyncio.create_task(anext(response.body))
                        await asyncio.sleep(0)
                        read.cancel("read-only")
                        with pytest.raises(asyncio.CancelledError):
                            await read
                pytest.fail("owner continued after cancellation")
            assert finished.is_set()

        transport = observed_transport(closing, release, finished)
        async with AsyncHttpClient(timeout=3, transport=transport) as client:
            task = asyncio.create_task(owner())
            try:
                await asyncio.wait_for(closing.wait(), 2)
                task.cancel("outer-first")
                await asyncio.sleep(0)
                if repeated:
                    task.cancel("outer-second")
                    await asyncio.sleep(0)
                assert not task.done()
            finally:
                release.set()
                await asyncio.wait_for(task, 2)
            assert await asyncio.to_thread(disconnected.wait, 2)
            assert (await client.request("GET", url)).text == marker
            assert len(clients) == 2

    asyncio.run(run())
