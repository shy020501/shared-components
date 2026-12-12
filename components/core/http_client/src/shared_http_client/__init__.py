"""HTTPX connection pools with a single, bounded retry policy."""

from __future__ import annotations

import asyncio
import math
import time
import zlib
from collections.abc import (
    AsyncGenerator,
    AsyncIterable,
    AsyncIterator,
    Callable,
    Coroutine,
    Generator,
    Iterable,
    Iterator,
    Mapping,
)
from contextlib import aclosing, asynccontextmanager, closing, contextmanager, suppress
from dataclasses import dataclass
from datetime import timedelta
from types import TracebackType
from typing import Any, Generic, Literal, NoReturn, TypeVar

import httpcore
import httpx

__all__ = ["AsyncHttpClient", "HttpClient", "HttpClientError", "StreamResponse"]

_T = TypeVar("_T")
_Kind = Literal["timeout", "transport", "status", "too_large"]
_Params = Mapping[str, str | int | float | bool | None]


class HttpClientError(Exception):
    """A failed request, without the URL, payload, or underlying exception."""

    def __init__(self, kind: _Kind, status: int | None, attempts: int) -> None:
        self.kind = kind
        self.status = status
        self.attempts = attempts
        super().__init__(kind, status, attempts)


def _raise_clean(error: Exception) -> NoReturn:
    # "from None" hides the caller's active exception but keeps a reference.
    # Clear that link after Python has attached it, then re-raise unchanged.
    try:
        raise error from None
    except Exception:
        error.__context__ = None
        raise


# Whole seconds representable by poll implementations using signed 32-bit ms.
_MAX_TIMEOUT = (2**31 - 1) // 1000


def _timeout(timeout: float, max_attempts: int) -> httpx.Timeout:
    if type(max_attempts) is not int or max_attempts < 1:
        _raise_clean(ValueError("max_attempts must be a positive integer"))
    if type(timeout) in (float, int) and timeout > 0:
        try:
            if math.isfinite(timeout):
                return httpx.Timeout(min(float(timeout), _MAX_TIMEOUT))
        except OverflowError:
            pass
    _raise_clean(ValueError("timeout must be positive and finite"))


def _headers(headers: Mapping[str, str] | None) -> httpx.Headers:
    try:
        return httpx.Headers(headers)
    except (ValueError, TypeError, AttributeError):
        pass
    _raise_clean(ValueError("invalid headers"))


class _Trace:
    """Per-attempt policy for HTTPcore's trace extension, before DEBUG formatting."""

    def __init__(self) -> None:
        self.timed_out = False
        self.closing = False
        self.write_failed = False

    def sync(self, event: str, info: dict[str, object]) -> None:
        if event == "connection.retry.started":
            # Even an injected HTTPTransport(retries=...) must not retry internally.
            if self.timed_out:
                raise httpx.ConnectTimeout("connection timeout")
            raise httpx.ConnectError("connection failure")
        if event.endswith((".send_request_headers.failed", ".send_request_body.failed")):
            # HTTPcore can still return response headers after a write error.
            self.write_failed = True
        if event.endswith((".complete", ".failed")):
            self.timed_out = isinstance(info.get("exception"), httpcore.ConnectTimeout)
            # Only completion diagnostics are disposable. Started events contain
            # live arguments that HTTPcore still needs for the operation.
            info.clear()

    async def async_(self, event: str, info: dict[str, object]) -> None:
        if event.endswith(".response_closed.started"):
            self.closing = True
        self.sync(event, info)


def _retry(request: httpx.Request, attempt: int, limit: int) -> bool:
    return attempt < limit and request.method in {"GET", "HEAD"} and not request.content


def _delay(attempt: int) -> float:
    return (0.05, 0.1, 0.2, 0.4, 0.8, 1.0)[min(attempt - 1, 5)]


def _status(response: httpx.Response, attempt: int, retry: bool) -> HttpClientError | None:
    if (
        retry
        and response.status_code in {502, 503, 504}
        and not response.is_stream_consumed
        and not response.is_closed
    ):
        return None
    return HttpClientError("status", response.status_code, attempt)


def _failure(
    exc: Exception, status: int | None, attempt: int, retry: bool
) -> HttpClientError | None:
    if status is not None and not 200 <= status < 300:
        # Closing an error response failed. Keep the original status and stop.
        return HttpClientError("status", status, attempt)
    if retry and status is None and isinstance(exc, httpx.ConnectError):
        return None
    if isinstance(exc, httpx.TimeoutException):
        return HttpClientError("timeout", status, attempt)
    return HttpClientError("transport", status, attempt)


@dataclass(frozen=True, repr=False)
class StreamResponse(Generic[_T]):
    """Successful response with a single-use body scoped to the stream context."""

    status_code: int
    headers: httpx.Headers
    body: _T


def _validate(json: object, content: object, limit: int | None) -> None:
    if content is not None and json is not None:
        _raise_clean(ValueError("content and json are mutually exclusive"))
    if limit is not None and (type(limit) is not int or limit < 0):
        _raise_clean(ValueError("max_response_bytes must be a nonnegative integer"))


def _chunk(data: bytes) -> bytes:
    if not isinstance(data, bytes):
        raise TypeError("expected a bytes chunk")
    return data


class _TooLarge(Exception):
    pass


class _Body:
    """Bound decompression before allocating the entire decoded wire chunk."""

    def __init__(self, response: httpx.Response, limit: int | None) -> None:
        self.remaining = limit
        self.cached = response.is_stream_consumed
        encoding = response.headers.get("content-encoding", "identity").strip().lower()
        self.decoder = None
        if self.cached or response.request.method == "HEAD" or response.status_code == 204:
            return
        if encoding == "gzip":
            self.decoder = zlib.decompressobj(16 + zlib.MAX_WBITS)
        elif encoding == "deflate":
            self.decoder = zlib.decompressobj()
        elif encoding != "identity":
            raise ValueError("unsupported content encoding")

    def decode(self, data: bytes) -> Iterator[bytes]:
        while data:
            if self.decoder is None:
                chunk, data = data, b""
            else:
                size = 65536 if self.remaining is None else min(65536, self.remaining + 1)
                chunk = self.decoder.decompress(data, size)
                if self.decoder.unused_data:
                    raise ValueError("trailing compressed data")
                data = self.decoder.unconsumed_tail
            if self.remaining is not None:
                self.remaining -= len(chunk)
                if self.remaining < 0:
                    raise _TooLarge
            if chunk:
                yield chunk

    def finish(self) -> None:
        if self.decoder is not None and not self.decoder.eof:
            raise ValueError("incomplete compressed body")


def _buffered(response: httpx.Response, content: bytes) -> httpx.Response:
    # The bytes are already decoded. Attach wire headers only after construction.
    result = httpx.Response(
        response.status_code,
        content=content,
        request=response.request,
        extensions=response.extensions,
        default_encoding=response.default_encoding,
    )
    result.headers = response.headers
    return result


def _read_error(exc: Exception, response: httpx.Response, attempt: int) -> NoReturn:
    kind: _Kind = "transport"
    if isinstance(exc, _TooLarge):
        kind = "too_large"
    elif isinstance(exc, httpx.TimeoutException):
        kind = "timeout"
    _raise_clean(HttpClientError(kind, response.status_code, attempt))


def _chunks(
    response: httpx.Response, attempt: int, limit: int | None
) -> Generator[bytes, None, None]:
    try:
        body = _Body(response, limit)
        for data in response.iter_bytes() if body.cached else response.iter_raw():
            yield from body.decode(data)
        body.finish()
    except Exception as exc:
        _read_error(exc, response, attempt)


def _request(
    method: str,
    url: str | httpx.URL,
    defaults: httpx.Headers,
    headers: Mapping[str, str] | None,
    params: _Params | None,
    json: object,
    content: Iterable[bytes] | AsyncIterable[bytes] | None,
    timeout: httpx.Timeout,
    trace: Callable,
) -> httpx.Request:
    merged = defaults.copy()
    merged.update(headers or {})
    return httpx.Request(
        method,
        url,
        headers=merged,
        params=params,
        json=json,
        content=content,
        extensions={"timeout": timeout.as_dict(), "trace": trace},
    )


class HttpClient:
    """Own a synchronous HTTPX transport until close() or context exit."""

    def __init__(
        self,
        *,
        timeout: float,
        max_attempts: int = 1,
        transport: httpx.BaseTransport | None = None,
        headers: Mapping[str, str] | None = None,
    ) -> None:
        self._timeout = _timeout(timeout, max_attempts)
        self._limit = max_attempts
        self._headers = _headers(headers)
        self._transport = (
            httpx.HTTPTransport(retries=0, trust_env=False) if transport is None else transport
        )
        self._closed = False

    def __enter__(self) -> HttpClient:
        if self._closed:
            _raise_clean(RuntimeError("client is closed"))
        return self

    def __exit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        tb: TracebackType | None,
    ) -> None:
        try:
            self.close()
        except RuntimeError:
            if exc is None:
                raise

    def close(self) -> None:
        if not self._closed:
            self._closed = True
            try:
                self._transport.close()
                return
            except Exception:
                pass
            _raise_clean(RuntimeError("transport close failed"))

    @contextmanager
    def _open(self, method, url, headers, params, json, content):
        for attempt in range(1, self._limit + 1):
            if self._closed:
                _raise_clean(RuntimeError("client is closed"))
            retry = False
            response = None
            trace = _Trace()
            try:
                source = iter(content) if content is not None else None
                try:
                    request = _request(
                        method,
                        url,
                        self._headers,
                        headers,
                        params,
                        json,
                        None if source is None else (_chunk(part) for part in source),
                        self._timeout,
                        trace.sync,
                    )
                    retry = source is None and _retry(request, attempt, self._limit)
                    started = time.monotonic()
                    response = self._transport.handle_request(request)
                    response.request = request
                except BaseException:
                    if hasattr(source, "close"):
                        with suppress(Exception):
                            source.close()
                    raise
                if hasattr(source, "close"):
                    source.close()
                if response.is_success:
                    if source is not None and trace.write_failed:
                        raise httpx.WriteError("incomplete upload")
                    break
                error = _status(response, attempt, retry)
                response.close()
            except BaseException as exc:
                if response is not None:
                    with suppress(Exception):
                        response.close()
                if not isinstance(exc, Exception):
                    raise
                status = None if response is None else response.status_code
                error = _failure(exc, status, attempt, retry)
            if error is not None:
                _raise_clean(error)
            time.sleep(_delay(attempt))
        else:
            raise AssertionError("unreachable")

        # The caller owns the block. Never retry or translate its exceptions.
        try:
            yield response, attempt, started
        except BaseException:
            with suppress(Exception):
                response.close()
            raise
        try:
            response.close()
        except Exception as exc:
            _read_error(exc, response, attempt)

    def request(
        self,
        method: str,
        url: str | httpx.URL,
        *,
        headers: Mapping[str, str] | None = None,
        params: _Params | None = None,
        json: object = None,
        content: Iterable[bytes] | None = None,
        max_response_bytes: int | None = None,
    ) -> httpx.Response:
        _validate(json, content, max_response_bytes)
        with self._open(method, url, headers, params, json, content) as (
            response,
            attempt,
            started,
        ):
            if max_response_bytes is None:
                try:
                    response.read()
                except Exception as exc:
                    _read_error(exc, response, attempt)
            else:
                buffer = bytearray()
                for part in _chunks(response, attempt, max_response_bytes):
                    buffer.extend(part)
                response = _buffered(response, bytes(buffer))
        response.elapsed = timedelta(seconds=time.monotonic() - started)
        return response

    @contextmanager
    def stream(
        self,
        method: str,
        url: str | httpx.URL,
        *,
        headers: Mapping[str, str] | None = None,
        params: _Params | None = None,
        json: object = None,
        content: Iterable[bytes] | None = None,
        max_response_bytes: int | None = None,
    ) -> Iterator[StreamResponse[Iterator[bytes]]]:
        _validate(json, content, max_response_bytes)
        with self._open(method, url, headers, params, json, content) as (response, attempt, _):
            with closing(_chunks(response, attempt, max_response_bytes)) as body:
                yield StreamResponse(response.status_code, response.headers, body)


async def _finish(
    operation: Coroutine[Any, Any, _T],
    *,
    can_cancel: Callable[[], bool] | None = None,
) -> _T:
    """Forward only the first cancellation to active I/O, never to cleanup."""
    task = asyncio.create_task(operation)
    try:
        # Wait without forwarding cancellation or injecting the transport's
        # exception into a suspended async generator via the event loop.
        await asyncio.wait({task})
    except asyncio.CancelledError:
        if can_cancel is not None and can_cancel():
            task.cancel()
        while not task.done():
            with suppress(asyncio.CancelledError, Exception):
                await asyncio.shield(task)
        if not task.cancelled():
            task.exception()  # Consume cleanup failures without masking cancellation.
        raise
    return task.result()


async def _async_chunks(
    response: httpx.Response, attempt: int, limit: int | None, trace: _Trace
) -> AsyncGenerator[bytes, None]:
    try:
        body = _Body(response, limit)
        raw = response.aiter_bytes() if body.cached else response.aiter_raw()
        while True:
            try:
                data = await _finish(
                    anext(raw), can_cancel=lambda: not trace.closing and not response.is_closed
                )
            except StopAsyncIteration:
                break
            for chunk in body.decode(data):
                yield chunk
        body.finish()
    except Exception as exc:
        _read_error(exc, response, attempt)


class AsyncHttpClient:
    """Own an asynchronous HTTPX transport until aclose() or context exit."""

    def __init__(
        self,
        *,
        timeout: float,
        max_attempts: int = 1,
        transport: httpx.AsyncBaseTransport | None = None,
        headers: Mapping[str, str] | None = None,
    ) -> None:
        self._timeout = _timeout(timeout, max_attempts)
        self._limit = max_attempts
        self._headers = _headers(headers)
        self._transport = (
            httpx.AsyncHTTPTransport(retries=0, trust_env=False) if transport is None else transport
        )
        self._closed = False

    async def __aenter__(self) -> AsyncHttpClient:
        if self._closed:
            _raise_clean(RuntimeError("client is closed"))
        return self

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        tb: TracebackType | None,
    ) -> None:
        try:
            await self.aclose()
        except RuntimeError:
            if exc is None:
                raise

    async def aclose(self) -> None:
        if not self._closed:
            self._closed = True
            try:
                await _finish(self._transport.aclose())
                return
            except Exception:
                pass
            _raise_clean(RuntimeError("transport close failed"))

    @asynccontextmanager
    async def _open(self, method, url, headers, params, json, content):
        async def send() -> None:
            # Keep ownership even if cancellation races with delivery of headers.
            nonlocal response
            response = await self._transport.handle_async_request(request)
            response.request = request

        for attempt in range(1, self._limit + 1):
            if self._closed:
                _raise_clean(RuntimeError("client is closed"))
            retry = False
            response = None
            trace = _Trace()
            try:
                source = aiter(content) if content is not None else None
                try:
                    request = _request(
                        method,
                        url,
                        self._headers,
                        headers,
                        params,
                        json,
                        None if source is None else (_chunk(part) async for part in source),
                        self._timeout,
                        trace.async_,
                    )
                    retry = source is None and _retry(request, attempt, self._limit)
                    started = time.monotonic()
                    await _finish(send(), can_cancel=lambda trace=trace: not trace.closing)
                except BaseException:
                    if hasattr(source, "aclose"):
                        with suppress(Exception, asyncio.CancelledError):
                            await _finish(source.aclose())
                    raise
                if hasattr(source, "aclose"):
                    await _finish(source.aclose())
                if response.is_success:
                    if source is not None and trace.write_failed:
                        raise httpx.WriteError("incomplete upload")
                    break
                error = _status(response, attempt, retry)
                await _finish(response.aclose())
            except BaseException as exc:
                if response is not None:
                    with suppress(Exception, asyncio.CancelledError):
                        await _finish(response.aclose())
                if not isinstance(exc, Exception):
                    raise
                status = None if response is None else response.status_code
                error = _failure(exc, status, attempt, retry)
            if error is not None:
                _raise_clean(error)
            await asyncio.sleep(_delay(attempt))
        else:
            raise AssertionError("unreachable")

        try:
            yield response, attempt, started, trace
        except BaseException:
            with suppress(Exception, asyncio.CancelledError):
                await _finish(response.aclose())
            raise
        try:
            await _finish(response.aclose())
        except Exception as exc:
            _read_error(exc, response, attempt)

    async def request(
        self,
        method: str,
        url: str | httpx.URL,
        *,
        headers: Mapping[str, str] | None = None,
        params: _Params | None = None,
        json: object = None,
        content: AsyncIterable[bytes] | None = None,
        max_response_bytes: int | None = None,
    ) -> httpx.Response:
        _validate(json, content, max_response_bytes)
        async with self._open(method, url, headers, params, json, content) as opened:
            response, attempt, started, trace = opened
            if max_response_bytes is None:
                try:
                    await _finish(
                        response.aread(),
                        can_cancel=lambda: not trace.closing and not response.is_closed,
                    )
                except Exception as exc:
                    _read_error(exc, response, attempt)
            else:
                buffer = bytearray()
                async for part in _async_chunks(response, attempt, max_response_bytes, trace):
                    buffer.extend(part)
                response = _buffered(response, bytes(buffer))
        response.elapsed = timedelta(seconds=time.monotonic() - started)
        return response

    @asynccontextmanager
    async def stream(
        self,
        method: str,
        url: str | httpx.URL,
        *,
        headers: Mapping[str, str] | None = None,
        params: _Params | None = None,
        json: object = None,
        content: AsyncIterable[bytes] | None = None,
        max_response_bytes: int | None = None,
    ) -> AsyncIterator[StreamResponse[AsyncIterator[bytes]]]:
        _validate(json, content, max_response_bytes)
        async with self._open(method, url, headers, params, json, content) as opened:
            response, attempt, _, trace = opened
            async with aclosing(
                _async_chunks(response, attempt, max_response_bytes, trace)
            ) as body:
                yield StreamResponse(response.status_code, response.headers, body)
