import asyncio
import logging
import secrets
import traceback

import httpcore
import httpx
import pytest
from shared_http_client import AsyncHttpClient, HttpClient, HttpClientError

URL = "https://example.invalid/items"


@pytest.fixture(params=[HttpClient, AsyncHttpClient], ids=["sync", "async"])
def client_type(request):
    return request.param


class Transport(httpx.MockTransport):
    def __init__(self, handler):
        super().__init__(handler)
        self.closed = 0

    def close(self):
        self.closed += 1

    async def aclose(self):
        self.closed += 1


def send(client, method="GET", url=URL, **kwargs):
    async def run():
        async with client:
            return await client.request(method, url, **kwargs)

    if isinstance(client, AsyncHttpClient):
        return asyncio.run(run())
    with client:
        return client.request(method, url, **kwargs)


@pytest.mark.parametrize("value", [0, -1, True, None, "1", float("nan"), float("inf"), 10**400])
def test_timeout(client_type, value):
    with pytest.raises(ValueError, match="timeout"):
        client_type(timeout=value)


@pytest.mark.parametrize("value", [0, -1, False, True, None, "2", 1.0, float("inf")])
def test_limit(client_type, value):
    with pytest.raises(ValueError, match="max_attempts"):
        client_type(timeout=1, max_attempts=value)


def test_request_and_lifetime(client_type):
    defaults = {"X-Shared": "shared", "X-Mode": "default"}
    transport = Transport(lambda request: httpx.Response(201, json={"ok": True}))
    client = client_type(timeout=0.25, headers=defaults, transport=transport)
    defaults.clear()
    response = send(
        client,
        "post",
        httpx.URL(URL),
        headers={"x-mode": "local"},
        params={"page": 2},
        json={"count": 3},
    )
    assert response.status_code == 201
    assert response.elapsed.total_seconds() >= 0
    assert response.is_closed and response.json() == {"ok": True}
    request = response.request
    assert request.headers["X-Shared"] == "shared"
    assert request.headers["X-Mode"] == "local"
    assert request.method == "POST" and request.content == b'{"count":3}'
    assert str(request.url) == URL + "?page=2"
    assert request.extensions["timeout"] == dict.fromkeys(
        ("read", "connect", "pool", "write"), 0.25
    )
    with pytest.raises(RuntimeError, match="closed"):
        send(client)
    assert transport.closed == 1


@pytest.mark.parametrize("outcome", [httpx.ConnectError, 502, 503, 504])
@pytest.mark.parametrize("method", ["get", "HEAD"])
@pytest.mark.parametrize("limit,success,expected", [(None, False, 1), (2, False, 2), (3, True, 2)])
def test_retry_matrix(client_type, outcome, method, limit, success, expected):
    requests = []
    responses = []

    def handler(request):
        requests.append(request)
        if success and len(requests) == 2:
            return httpx.Response(200, stream=httpx.ByteStream(b"done"))
        if outcome is httpx.ConnectError:
            raise outcome("unavailable")
        response = httpx.Response(outcome, stream=httpx.ByteStream(b"unread"))
        responses.append(response)
        return response

    transport = Transport(handler)
    options = {} if limit is None else {"max_attempts": limit}
    client = client_type(timeout=1, transport=transport, **options)
    if success:
        assert send(client, method).content == b"done"
    else:
        with pytest.raises(HttpClientError) as caught:
            send(client, method)
        kind, status = ("transport", None) if outcome is httpx.ConnectError else ("status", outcome)
        assert caught.value.args == (kind, status, expected)
    assert len(requests) == expected
    assert all(r.is_closed and not r.is_stream_consumed for r in responses)
    assert transport.closed == 1


@pytest.mark.parametrize(
    "method,body,outcome,kind",
    [
        ("POST", None, httpx.ConnectError, "transport"),
        ("POST", {}, 503, "status"),
        ("PUT", None, 504, "status"),
        ("DELETE", None, 502, "status"),
        ("GET", False, httpx.ConnectError, "transport"),
        ("HEAD", {}, 503, "status"),
        ("GET", None, 301, "status"),
        ("GET", None, 401, "status"),
        ("HEAD", None, 403, "status"),
        ("GET", None, 407, "status"),
        ("GET", None, 429, "status"),
        ("GET", None, 500, "status"),
        ("GET", None, httpx.ReadTimeout, "timeout"),
        ("HEAD", None, httpx.PoolTimeout, "timeout"),
        ("GET", None, httpx.ConnectTimeout, "timeout"),
        ("GET", None, httpx.WriteTimeout, "timeout"),
        ("GET", None, httpx.ReadError, "transport"),
        ("GET", None, httpx.RemoteProtocolError, "transport"),
    ],
)
def test_never_retry(client_type, method, body, outcome, kind):
    calls = []

    def handler(request):
        calls.append(request)
        if isinstance(outcome, int):
            return httpx.Response(outcome, stream=httpx.ByteStream(b""))
        raise outcome("failure")

    transport = Transport(handler)
    client = client_type(timeout=1, max_attempts=3, transport=transport)
    with pytest.raises(HttpClientError) as caught:
        send(client, method, json=body)
    error = caught.value
    assert error.kind == kind and error.attempts == len(calls) == 1
    assert error.status == (outcome if isinstance(outcome, int) else None)
    assert transport.closed == 1


class BrokenStream(httpx.SyncByteStream, httpx.AsyncByteStream):
    closed = False

    def __iter__(self):
        yield b"partial"
        raise httpx.ConnectError("after headers")

    async def __aiter__(self):
        for chunk in self:
            yield chunk

    def close(self):
        self.closed = True

    async def aclose(self):
        self.close()


def test_consumed_response_and_partial_body(client_type):
    for consumed in (True, False):
        stream = BrokenStream()
        calls = []

        def handler(request, consumed=consumed, stream=stream, calls=calls):
            calls.append(request)
            if consumed:
                return httpx.Response(503, content=b"read")
            return httpx.Response(200, stream=stream)

        client = client_type(timeout=1, max_attempts=3, transport=Transport(handler))
        with pytest.raises(HttpClientError) as caught:
            send(client)
        assert len(calls) == 1
        if consumed:
            assert caught.value.args == ("status", 503, 1)
        else:
            assert caught.value.args == ("transport", 200, 1)
            assert stream.closed


@pytest.mark.parametrize("outcome", [httpx.ReadTimeout, httpx.ConnectError, ValueError, 403])
def test_no_sensitive_data(client_type, caplog, outcome):
    caplog.set_level(logging.DEBUG)
    values = [secrets.token_hex() for _ in range(4)]

    def handler(request):
        if outcome == 403:
            return httpx.Response(403, headers={"Set-Cookie": values[1]}, text=values[3])
        try:
            raise ValueError(values[2])
        except ValueError as exc:
            raise outcome(" ".join(values)) from exc

    client = client_type(
        timeout=1, headers={"Authorization": values[0]}, transport=Transport(handler)
    )
    with pytest.raises(HttpClientError) as caught:
        send(client, "POST", headers={"Cookie": values[1]}, params={"k": values[2]}, json=values[3])
    error = caught.value
    assert error.__cause__ is error.__context__ is None
    displayed = repr(error) + str(vars(error)) + "".join(traceback.format_exception(error))
    assert not any(v in displayed or v in caplog.text for v in values)


def test_bad_input_has_no_chain(client_type):
    with pytest.raises(ValueError, match="headers") as caught:
        client_type(timeout=1, headers={"A": "한글"})
    assert caught.value.__context__ is None
    client = client_type(timeout=1, transport=Transport(lambda request: httpx.Response(200)))
    with pytest.raises(HttpClientError) as caught:
        send(client, url="https://example.invalid:bad/")
    assert caught.value.args == ("transport", None, 1)
    assert caught.value.__context__ is None


def test_backoff_limit(client_type, monkeypatch):
    delays = []

    async def pause(seconds):
        delays.append(seconds)

    monkeypatch.setattr("time.sleep", delays.append)
    monkeypatch.setattr("asyncio.sleep", pause)
    transport = Transport(lambda r: httpx.Response(503, stream=httpx.ByteStream(b"")))
    with pytest.raises(HttpClientError) as caught:
        send(client_type(timeout=1, max_attempts=9, transport=transport))
    assert caught.value.attempts == 9
    assert delays == [0.05, 0.1, 0.2, 0.4, 0.8, 1, 1, 1]


def test_cancel_retry_wait():
    async def run():
        started = asyncio.Event()
        attempts = []

        async def handler(request):
            attempts.append(request)
            started.set()
            raise httpx.ConnectError("offline")

        transport = Transport(handler)
        client = AsyncHttpClient(timeout=1, max_attempts=3, transport=transport)
        async with client:
            task = asyncio.create_task(client.request("GET", URL))
            await asyncio.wait_for(started.wait(), 1)
            task.cancel()
            with pytest.raises(asyncio.CancelledError):
                await task
        assert transport.closed == len(attempts) == 1

    asyncio.run(run())


def test_close_failure_does_not_leak_or_mask(client_type):
    class FailingTransport(Transport):
        def close(self):
            raise ValueError(secrets.token_hex())

        async def aclose(self):
            self.close()

    for status in (200, 401):
        transport = FailingTransport(lambda r, status=status: httpx.Response(status))
        client = client_type(timeout=1, transport=transport)
        with pytest.raises(RuntimeError if status == 200 else HttpClientError) as caught:
            send(client)
        assert caught.value.__context__ is None
        if status == 200:
            assert str(caught.value) == "transport close failed"
        else:
            assert caught.value.status == 401


def test_cancel_while_reading():
    async def run():
        reading = asyncio.Event()
        closed = asyncio.Event()

        class Stream(httpx.AsyncByteStream):
            async def __aiter__(self):
                yield b"partial"
                reading.set()
                await asyncio.Event().wait()

            async def aclose(self):
                closed.set()
                raise httpx.ReadError("cleanup failure")

        transport = Transport(lambda request: httpx.Response(200, stream=Stream()))
        async with AsyncHttpClient(timeout=1, transport=transport) as client:
            task = asyncio.create_task(client.request("GET", URL))
            await asyncio.wait_for(reading.wait(), 1)
            task.cancel()
            with pytest.raises(asyncio.CancelledError):
                await task
            assert closed.is_set()
        assert transport.closed == 1

    asyncio.run(run())


def test_header_override_and_cookie_are_not_reused(client_type):
    requests = []

    def handler(request):
        requests.append(request)
        return httpx.Response(204, headers={"Set-Cookie": "test=1"})

    client = client_type(timeout=1, headers={"X-Mode": "default"}, transport=Transport(handler))

    async def run():
        async with client:
            await client.request("GET", URL, headers={"x-mode": "local"})
            await client.request("GET", URL)

    if client_type is AsyncHttpClient:
        asyncio.run(run())
    else:
        with client:
            client.request("GET", URL, headers={"x-mode": "local"})
            client.request("GET", URL)
    assert [r.headers["x-mode"] for r in requests] == ["local", "default"]
    assert "cookie" not in requests[1].headers


def test_nested_connect_timeout_stays_timeout(client_type):
    calls = []

    def handler(request):
        calls.append(request)
        trace = request.extensions["trace"]
        trace("connection.connect_tcp.failed", {"exception": httpcore.ConnectTimeout()})
        trace("connection.retry.started", {})

    async def async_handler(request):
        calls.append(request)
        trace = request.extensions["trace"]
        await trace("connection.connect_tcp.failed", {"exception": httpcore.ConnectTimeout()})
        await trace("connection.retry.started", {})

    transport = Transport(async_handler if client_type is AsyncHttpClient else handler)
    with pytest.raises(HttpClientError) as caught:
        send(client_type(timeout=1, max_attempts=3, transport=transport))
    assert caught.value.args == ("timeout", None, 1)
    assert len(calls) == 1


@pytest.mark.parametrize("timeout", [2_147_483, 2_147_484, 1e20])
def test_large_timeout_is_portable(client_type, timeout):
    client = client_type(timeout=timeout, transport=Transport(lambda request: httpx.Response(204)))
    response = send(client)
    assert response.request.extensions["timeout"] == dict.fromkeys(
        ("read", "connect", "pool", "write"), 2_147_483
    )


@pytest.mark.parametrize(
    "status,read_fails,kind",
    [
        (200, True, "timeout"),
        (200, False, "transport"),
        (401, False, "status"),
        (503, False, "status"),
    ],
)
def test_stream_close_failure_preserves_first_error(client_type, status, read_fails, kind):
    class Stream(BrokenStream):
        def __iter__(self):
            yield b"partial"
            if read_fails:
                raise httpx.ReadTimeout("read")

        def close(self):
            self.closed = True
            raise httpx.CloseError("close")

    stream = Stream()
    transport = Transport(lambda request: httpx.Response(status, stream=stream))
    with pytest.raises(HttpClientError) as caught:
        send(client_type(timeout=1, transport=transport, max_attempts=3))
    assert caught.value.args == (kind, status, 1)
    assert caught.value.__cause__ is caught.value.__context__ is None
    assert stream.closed


@pytest.mark.parametrize("outcome", ["status", "transport", "timeout"])
def test_request_during_host_exception(client_type, outcome):
    marker = secrets.token_hex()

    def handler(request):
        if outcome == "status":
            return httpx.Response(403)
        if outcome == "timeout":
            raise httpx.ReadTimeout(marker)
        raise httpx.ConnectError(marker)

    def check(error):
        assert error.kind == outcome
        assert error.__context__ is error.__cause__ is None
        assert marker not in "".join(traceback.format_exception(error))

    async def async_handler(request):
        await asyncio.sleep(0)
        return handler(request)

    transport = Transport(async_handler if client_type is AsyncHttpClient else handler)
    client = client_type(timeout=1, transport=transport)

    async def run():
        async with client:
            try:
                raise ValueError(marker)
            except ValueError:
                with pytest.raises(HttpClientError) as caught:
                    await client.request("GET", URL)
                check(caught.value)

    if client_type is AsyncHttpClient:
        asyncio.run(run())
    else:
        with client:
            try:
                raise ValueError(marker)
            except ValueError:
                with pytest.raises(HttpClientError) as caught:
                    client.request("GET", URL)
                check(caught.value)


@pytest.mark.parametrize("resource", ["stream", "pool"])
@pytest.mark.parametrize("fail", [False, True])
def test_repeated_cancel_waits_for_cleanup(resource, fail):
    async def run():
        started = asyncio.Event()
        release = asyncio.Event()
        closed = asyncio.Event()

        async def cleanup():
            started.set()
            await release.wait()
            closed.set()
            if fail:
                raise httpx.CloseError("cleanup")

        class Stream(httpx.AsyncByteStream):
            async def __aiter__(self):
                yield b"done"

            async def aclose(self):
                if resource == "stream":
                    await cleanup()

        class SlowTransport(Transport):
            async def aclose(self):
                if resource == "pool":
                    await cleanup()

        client = AsyncHttpClient(
            timeout=1, transport=SlowTransport(lambda r: httpx.Response(200, stream=Stream()))
        )
        async with client:
            operation = client.request("GET", URL) if resource == "stream" else client.aclose()

            async def caller():
                # Check inside the task: Python 3.10 drops the cancellation
                # message when another task awaits a cancelled task.
                with pytest.raises(asyncio.CancelledError, match="first"):
                    await operation
                assert closed.is_set()

            task = asyncio.create_task(caller())
            await asyncio.wait_for(started.wait(), 1)
            for message in ("first", "second"):
                task.cancel(message)
                await asyncio.sleep(0)
            release.set()
            await asyncio.wait_for(task, 1)

    asyncio.run(run())


def test_configuration_error_during_host_exception(client_type):
    try:
        raise ValueError(secrets.token_hex())
    except ValueError:
        with pytest.raises(ValueError) as caught:
            client_type(timeout=0)
        assert caught.value.__context__ is caught.value.__cause__ is None
