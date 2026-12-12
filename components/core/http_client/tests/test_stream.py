import asyncio
import gzip
import secrets
import traceback
import zlib
from contextvars import ContextVar

import httpcore
import httpx
import pytest
from shared_http_client import AsyncHttpClient, HttpClient, HttpClientError, StreamResponse

URL = "https://example.invalid/"


@pytest.fixture(params=["sync", "async"])
def run(request):
    """Apply the same public contract to both execution models."""

    def invoke(handler, *, stream=True, upload=None, **options):
        transport = httpx.MockTransport(handler)

        async def send():
            async with AsyncHttpClient(timeout=1, max_attempts=2, transport=transport) as client:
                if upload is not None:

                    async def source():
                        for part in upload:
                            yield part

                    options["content"] = source()
                if not stream:
                    response = await client.request("GET", URL, **options)
                    assert response.is_closed and response.elapsed.total_seconds() >= 0
                    return response.content
                async with client.stream("GET", URL, **options) as response:
                    assert isinstance(response, StreamResponse)
                    return b"".join([part async for part in response.body])

        async def caller():
            try:
                raise RuntimeError("caller")
            except RuntimeError:
                return await send()

        if request.param == "async":
            return asyncio.run(caller())
        try:
            raise RuntimeError("caller")
        except RuntimeError:
            return send_sync(transport, upload, stream, options)

    def send_sync(transport, upload, stream, options):
        with HttpClient(timeout=1, max_attempts=2, transport=transport) as client:
            if upload is not None:
                options["content"] = iter(upload)
            if not stream:
                response = client.request("GET", URL, **options)
                assert response.is_closed and response.elapsed.total_seconds() >= 0
                return response.content
            with client.stream("GET", URL, **options) as response:
                assert isinstance(response, StreamResponse)
                return b"".join(response.body)

    return invoke


@pytest.mark.parametrize("stream", [True, False])
def test_validation(run, stream):
    def unexpected(request):
        pytest.fail("must reject before sending")

    for limit in (-1, False, True, 1.0, "1"):
        with pytest.raises(ValueError, match="max_response_bytes"):
            run(unexpected, stream=stream, max_response_bytes=limit)
    with pytest.raises(ValueError, match="json"):
        run(unexpected, stream=stream, json=False, upload=[])


class Parts(httpx.SyncByteStream, httpx.AsyncByteStream):
    def __init__(self, data, fail=False):
        self.data = data
        self.fail = fail
        self.closed = 0

    def __iter__(self):
        yield self.data[:1]
        yield self.data[1:]
        if self.fail:
            raise httpx.ConnectError(self.data.decode())

    async def __aiter__(self):
        for part in self:
            yield part

    def close(self):
        self.closed += 1
        if self.fail:
            raise httpx.CloseError(self.data.decode())

    async def aclose(self):
        self.close()


@pytest.mark.parametrize("stream", [True, False])
@pytest.mark.parametrize("encoding", ["identity", "gzip", "deflate", "cached"])
def test_limit(run, stream, encoding):
    data = b"x" * 200_000
    wire = {"gzip": gzip.compress, "deflate": zlib.compress}.get(encoding, bytes)(data)
    sources = []

    def handler(request):
        if encoding == "cached":
            return httpx.Response(201, content=data)
        sources.append(Parts(wire))
        return httpx.Response(201, headers={"Content-Encoding": encoding}, stream=sources[-1])

    for limit in (len(data), len(data) + 1):
        assert run(handler, stream=stream, max_response_bytes=limit) == data
    with pytest.raises(HttpClientError) as caught:
        run(handler, stream=stream, max_response_bytes=len(data) - 1)
    assert caught.value.args == ("too_large", 201, 1)
    assert all(source.closed == 1 for source in sources)
    assert run(lambda r: httpx.Response(204), stream=stream, max_response_bytes=0) == b""


@pytest.mark.parametrize(
    "encoding,data",
    [
        ("gzip", gzip.compress(b"data")[:-1]),
        ("gzip", gzip.compress(b"data") + b"tail"),
        ("deflate", b"broken"),
        ("unknown", b"x"),
        ("gzip, gzip", b"x"),
    ],
)
def test_invalid_encoding(run, encoding, data):
    source = Parts(data)
    with pytest.raises(HttpClientError) as caught:
        run(lambda r: httpx.Response(200, headers={"Content-Encoding": encoding}, stream=source))
    assert caught.value.args == ("transport", 200, 1)
    assert source.closed == 1


@pytest.mark.parametrize("stream", [True, False])
@pytest.mark.parametrize("outcome", ["connect", "status", "read", "limit", "invalid"])
def test_one_attempt_no_chain(run, stream, outcome):
    marker = secrets.token_hex()
    calls = []
    source = Parts(marker.encode(), fail=True)

    def handler(request):
        calls.append(request.content)
        if outcome == "connect":
            raise httpx.ConnectError(marker)
        if outcome == "status":
            return httpx.Response(503, stream=httpx.ByteStream(b""))
        return httpx.Response(200, stream=source)

    with pytest.raises(HttpClientError) as caught:
        run(
            handler,
            stream=stream,
            upload=[b"a", marker if outcome == "invalid" else b"b"],
            max_response_bytes=1 if outcome == "limit" else None,
        )
    assert caught.value.__context__ is caught.value.__cause__ is None
    assert marker not in "".join(traceback.format_exception(caught.value))
    assert calls == ([] if outcome == "invalid" else [b"ab"])
    kind = {"limit": "too_large", "status": "status"}.get(outcome, "transport")
    status = {"limit": 200, "read": 200, "status": 503}.get(outcome)
    assert caught.value.args == (kind, status, 1)
    assert source.closed == int(status == 200)


def test_stream_retry_before_consumption_only(run):
    sources = [Parts(b"unread"), Parts(b"read", fail=True)]
    statuses = iter((502, 200))

    def handler(request):
        status = next(statuses)
        return httpx.Response(status, stream=sources[int(status == 200)])

    with pytest.raises(HttpClientError) as caught:
        run(handler)
    assert caught.value.args == ("transport", 200, 2)
    assert [s.closed for s in sources] == [1, 1]


@pytest.mark.parametrize("asynchronous", [False, True])
def test_failed_write_with_early_success(asynchronous):
    closed = []
    response = httpx.Response(200, stream=httpx.ByteStream(b""))
    event = "http11.send_request_body.failed"

    class Transport(httpx.BaseTransport, httpx.AsyncBaseTransport):
        def handle_request(self, request):
            assert next(iter(request.stream)) == b"a"
            request.extensions["trace"](event, {"exception": httpcore.WriteError()})
            return response

        async def handle_async_request(self, request):
            assert await anext(aiter(request.stream)) == b"a"
            await request.extensions["trace"](event, {"exception": httpcore.WriteError()})
            return response

    def source():
        try:
            yield b"a"
            pytest.fail("must stop after write failure")
        finally:
            closed.append(True)

    async def run():
        async def upload():
            try:
                yield b"a"
                pytest.fail("must stop after write failure")
            finally:
                await asyncio.sleep(0)
                closed.append(True)

        async with AsyncHttpClient(timeout=1, transport=Transport()) as client:
            with pytest.raises(HttpClientError) as caught:
                await client.request("GET", URL, content=upload())
            assert closed == [True]
            return caught.value

    if asynchronous:
        error = asyncio.run(run())
    else:
        with HttpClient(timeout=1, transport=Transport()) as client:
            with pytest.raises(HttpClientError) as caught:
                client.request("GET", URL, content=source())
            error = caught.value
    assert error.args == ("transport", 200, 1)
    assert response.is_closed and closed == [True]


@pytest.mark.parametrize("mode", ["default", "limited", "stream", "early", "overflow"])
def test_response_context(mode):
    value = ContextVar("value", default=None)
    events = []

    class Stream(httpx.AsyncByteStream):
        async def __aiter__(self):
            assert value.get() == "transport"
            token = value.set("reading")
            try:
                yield b"a"
                assert value.get() == "reading"
                yield b"b"
            finally:
                value.reset(token)
                events.append("read")

        async def aclose(self):
            assert value.get() == "transport"
            value.reset(self.token)
            events.append("closed")

    class Transport(httpx.AsyncBaseTransport):
        async def handle_async_request(self, request):
            stream = Stream()
            stream.token = value.set("transport")
            return httpx.Response(200, stream=stream)

    async def run():
        async with AsyncHttpClient(timeout=1, transport=Transport()) as client:
            if mode in ("default", "limited"):
                options = {} if mode == "default" else {"max_response_bytes": 2}
                assert (await client.request("GET", URL, **options)).content == b"ab"
            elif mode == "overflow":
                with pytest.raises(HttpClientError) as caught:
                    await client.request("GET", URL, max_response_bytes=1)
                assert caught.value.kind == "too_large"
            else:
                async with client.stream("GET", URL) as result:
                    assert value.get() is None
                    assert await anext(result.body) == b"a"
                    assert events == []
                    if mode != "early":
                        assert await anext(result.body) == b"b"
                        assert await anext(result.body, None) is None
            assert value.get() is None
            assert events == ["read", "closed"]

    asyncio.run(run())


@pytest.mark.parametrize("stream", [False, True])
@pytest.mark.parametrize("mode", ["failure", "cancel"])
def test_interrupted_write_closes_generator_in_context(stream, mode):
    value = ContextVar("upload")

    async def run():
        writing = asyncio.Event()
        closing = asyncio.Event()
        release = asyncio.Event()
        lock = asyncio.Lock()

        async def upload():
            await lock.acquire()
            token = value.set(True)
            try:
                yield b"first"
            finally:
                closing.set()
                await release.wait()
                value.reset(token)
                lock.release()

        class Transport(httpx.AsyncBaseTransport):
            async def handle_async_request(self, request):
                assert await anext(aiter(request.stream)) == b"first"
                writing.set()
                if mode == "cancel":
                    await asyncio.Event().wait()
                raise httpx.WriteTimeout("failure")

        async def post():
            if stream:
                async with client.stream("POST", URL, content=upload()):
                    pytest.fail("unexpected response")
            else:
                await client.request("POST", URL, content=upload())

        async def caller():
            if mode == "cancel":
                with pytest.raises(asyncio.CancelledError, match="first"):
                    await post()
            else:
                with pytest.raises(HttpClientError) as caught:
                    await post()
                assert caught.value.args == ("timeout", None, 1)
            assert not lock.locked()

        async with AsyncHttpClient(timeout=1, transport=Transport()) as client:
            task = asyncio.create_task(caller())
            await asyncio.wait_for(writing.wait(), 2)
            if mode == "cancel":
                task.cancel("first")
            await asyncio.wait_for(closing.wait(), 2)
            if mode == "cancel":
                task.cancel("second")
                await asyncio.sleep(0)
            release.set()
            await asyncio.wait_for(task, 2)

    asyncio.run(run())


@pytest.mark.parametrize("stream", [False, True])
@pytest.mark.parametrize("stage", ["source", "retry"])
def test_cancel_during_cleanup_stops_exchange(stream, stage):
    async def run():
        closing = asyncio.Event()
        release = asyncio.Event()
        calls = []
        events = []

        async def cleanup():
            closing.set()
            await release.wait()
            events.append("closed")

        class Upload:
            def __aiter__(self):
                return self

            async def __anext__(self):
                raise StopAsyncIteration

            async def aclose(self):
                await cleanup()

        class ResponseBody(httpx.AsyncByteStream):
            async def __aiter__(self):
                events.append("read")
                yield b"data"

            async def aclose(self):
                if stage == "retry":
                    await cleanup()

        def handle(request):
            calls.append(request.method)
            return httpx.Response(503 if stage == "retry" else 200, stream=ResponseBody())

        async def caller():
            source = Upload() if stage == "source" else None
            with pytest.raises(asyncio.CancelledError, match="first"):
                if stream:
                    async with client.stream("GET", URL, content=source):
                        pytest.fail("unexpected response")
                else:
                    await client.request("GET", URL, content=source)

        async with AsyncHttpClient(
            timeout=1, max_attempts=2, transport=httpx.MockTransport(handle)
        ) as client:
            task = asyncio.create_task(caller())
            await asyncio.wait_for(closing.wait(), 1)
            task.cancel("first")
            await asyncio.sleep(0)
            task.cancel("second")
            await asyncio.sleep(0)
            release.set()
            await asyncio.wait_for(task, 1)
        assert calls == ["GET"] and events == ["closed"]

    asyncio.run(run())


def test_caught_stream_read_cancellation():
    async def run():
        reading = asyncio.Event()
        closed = asyncio.Event()

        class Body(httpx.AsyncByteStream):
            async def __aiter__(self):
                reading.set()
                await asyncio.Event().wait()
                yield b"never"

            async def aclose(self):
                closed.set()

        transport = httpx.MockTransport(lambda r: httpx.Response(200, stream=Body()))
        async with AsyncHttpClient(timeout=1, transport=transport) as client:
            async with client.stream("GET", URL) as response:
                task = asyncio.create_task(anext(response.body))
                await reading.wait()
                task.cancel()
                with pytest.raises(asyncio.CancelledError):
                    await task
            assert closed.is_set()

    asyncio.run(asyncio.wait_for(run(), 2))


@pytest.mark.parametrize("asynchronous", [False, True])
def test_stream_keeps_compressed_headers(asynchronous):
    data = b"decoded" * 1000
    wire = gzip.compress(data)
    headers = {"Content-Encoding": "gzip", "Content-Length": str(len(wire))}
    transport = httpx.MockTransport(
        lambda r: httpx.Response(200, headers=headers, stream=Parts(wire))
    )

    async def run():
        async with AsyncHttpClient(timeout=1, transport=transport) as client:
            async with client.stream("GET", URL) as result:
                assert result.headers == httpx.Headers(headers)
                assert b"".join([part async for part in result.body]) == data

    if asynchronous:
        asyncio.run(run())
    else:
        with HttpClient(timeout=1, transport=transport) as client:
            with client.stream("GET", URL) as result:
                assert result.headers == httpx.Headers(headers)
                assert b"".join(result.body) == data
