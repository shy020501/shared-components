"""HTTPX connection pools with a single, bounded retry policy."""

from __future__ import annotations

import asyncio
import math
import time
from collections.abc import Mapping
from types import TracebackType
from typing import Literal

import httpcore
import httpx

__all__ = ["AsyncHttpClient", "HttpClient", "HttpClientError"]

_Kind = Literal["timeout", "transport", "status"]
_Params = Mapping[str, str | int | float | bool | None]


class HttpClientError(Exception):
    """A failed request, without the URL, payload, or underlying exception."""

    def __init__(self, kind: _Kind, status: int | None, attempts: int) -> None:
        self.kind = kind
        self.status = status
        self.attempts = attempts
        super().__init__(kind, status, attempts)


def _timeout(timeout: float, max_attempts: int) -> httpx.Timeout:
    if type(max_attempts) is not int or max_attempts < 1:
        raise ValueError("max_attempts must be a positive integer")
    if type(timeout) in (float, int) and timeout > 0:
        try:
            if math.isfinite(timeout):
                return httpx.Timeout(float(timeout))
        except OverflowError:
            pass
    raise ValueError("timeout must be positive and finite")


def _headers(headers: Mapping[str, str] | None) -> httpx.Headers:
    try:
        return httpx.Headers(headers)
    except (ValueError, TypeError, AttributeError):
        pass
    raise ValueError("invalid headers")


class _Trace:
    """Per-attempt policy for HTTPcore's trace extension, before DEBUG formatting."""

    def __init__(self) -> None:
        self.timed_out = False

    def sync(self, event: str, info: dict[str, object]) -> None:
        if event == "connection.retry.started":
            # Even an injected HTTPTransport(retries=...) must not retry internally.
            if self.timed_out:
                raise httpx.ConnectTimeout("connection timeout")
            raise httpx.ConnectError("connection failure")
        if event.endswith((".complete", ".failed")):
            self.timed_out = isinstance(info.get("exception"), httpcore.ConnectTimeout)
            # Only completion diagnostics are disposable. Started events contain
            # live arguments that HTTPcore still needs for the operation.
            info.clear()

    async def async_(self, event: str, info: dict[str, object]) -> None:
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
    if retry and status is None and isinstance(exc, httpx.ConnectError):
        return None
    if isinstance(exc, httpx.TimeoutException):
        return HttpClientError("timeout", status, attempt)
    return HttpClientError("transport", status, attempt)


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
            raise RuntimeError("client is closed")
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
            raise RuntimeError("transport close failed")

    def request(
        self,
        method: str,
        url: str | httpx.URL,
        *,
        headers: Mapping[str, str] | None = None,
        params: _Params | None = None,
        json: object = None,
    ) -> httpx.Response:
        for attempt in range(1, self._limit + 1):
            if self._closed:
                raise RuntimeError("client is closed")
            retry = False
            status = None
            try:
                merged = self._headers.copy()
                merged.update(headers or {})
                request = httpx.Request(
                    method,
                    url,
                    headers=merged,
                    params=params,
                    json=json,
                    extensions={"timeout": self._timeout.as_dict(), "trace": _Trace().sync},
                )
                retry = _retry(request, attempt, self._limit)
                response = self._transport.handle_request(request)
                try:
                    response.request = request
                    status = response.status_code
                    if response.is_success:
                        response.read()
                        return response
                    error = _status(response, attempt, retry)
                finally:
                    response.close()
            except Exception as exc:
                error = _failure(exc, status, attempt, retry)
            # Raising outside the handler also drops the implicit context.
            if error is not None:
                raise error
            time.sleep(_delay(attempt))
        raise AssertionError("unreachable")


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
            raise RuntimeError("client is closed")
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
                await self._transport.aclose()
                return
            except Exception:
                pass
            raise RuntimeError("transport close failed")

    async def request(
        self,
        method: str,
        url: str | httpx.URL,
        *,
        headers: Mapping[str, str] | None = None,
        params: _Params | None = None,
        json: object = None,
    ) -> httpx.Response:
        for attempt in range(1, self._limit + 1):
            if self._closed:
                raise RuntimeError("client is closed")
            retry = False
            status = None
            try:
                merged = self._headers.copy()
                merged.update(headers or {})
                request = httpx.Request(
                    method,
                    url,
                    headers=merged,
                    params=params,
                    json=json,
                    extensions={"timeout": self._timeout.as_dict(), "trace": _Trace().async_},
                )
                retry = _retry(request, attempt, self._limit)
                response = await self._transport.handle_async_request(request)
                try:
                    response.request = request
                    status = response.status_code
                    if response.is_success:
                        await response.aread()
                        return response
                    error = _status(response, attempt, retry)
                except asyncio.CancelledError:
                    # A broken custom stream must not replace cancellation.
                    try:
                        await response.aclose()
                    except Exception:
                        pass
                    raise
                finally:
                    if not response.is_closed:
                        await response.aclose()
            except Exception as exc:
                error = _failure(exc, status, attempt, retry)
            # Raising outside the handler also drops the implicit context.
            if error is not None:
                raise error
            await asyncio.sleep(_delay(attempt))
        raise AssertionError("unreachable")
