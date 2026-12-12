"""Independent streaming clients and HTTP integration checks for the file API."""

import asyncio
import hashlib
from unittest import TestCase
from unittest.mock import patch

from aiohttp import ClientSession
from api import serve
from backend import CHUNK
from checks import check_result, forget, wait
from shared_http_client import AsyncHttpClient, HttpClient, HttpClientError


def payload(mib):
    for index in range(mib):
        yield index.to_bytes(4) * (CHUNK // 4)


def check_headers(reply, size, digest):
    assert reply.status_code == 200
    assert int(reply.headers["Content-Length"]) == size
    assert reply.headers["X-SHA256"] == digest


def sync_put(url, mib):
    with HttpClient(timeout=60) as client:
        response = client.request("PUT", url, content=payload(mib), max_response_bytes=8192)
        assert response.status_code == 202
        return response.json()["task"]


def sync_get(url, size, digest):
    received = hashlib.sha256()
    total = 0
    with HttpClient(timeout=60) as client:
        with client.stream("GET", url, max_response_bytes=size) as reply:
            check_headers(reply, size, digest)
            for chunk in reply.body:
                received.update(chunk)
                total += len(chunk)
    assert total == size and received.hexdigest() == digest


async def async_put(url, mib):
    async def chunks():
        for chunk in payload(mib):
            yield chunk

    async with AsyncHttpClient(timeout=60) as client:
        response = await client.request("PUT", url, content=chunks(), max_response_bytes=8192)
        assert response.status_code == 202
        return response.json()["task"]


async def async_get(url, size, digest):
    received = hashlib.sha256()
    total = 0
    async with AsyncHttpClient(timeout=60) as client:
        async with client.stream("GET", url, max_response_bytes=size) as reply:
            check_headers(reply, size, digest)
            async for chunk in reply.body:
                received.update(chunk)
                total += len(chunk)
    assert total == size and received.hexdigest() == digest


async def cancel_upload(backend, http, url, name):
    closed = asyncio.Event()

    async def partial():
        try:
            yield bytes(CHUNK)
            await asyncio.Event().wait()
        finally:
            closed.set()

    async with AsyncHttpClient(timeout=10, max_attempts=2) as client:
        upload = asyncio.create_task(client.request("PUT", url, content=partial()))
        try:
            async with asyncio.timeout(10):
                while not any(p.stat().st_size for p in backend.scratch.iterdir()):
                    await asyncio.sleep(0.01)
                await check_result(http, name, None)
        finally:
            upload.cancel()
            with TestCase().assertRaises(asyncio.CancelledError):
                await upload
        assert closed.is_set()
    await idle(backend)
    assert await backend.lookup(name) is None


async def interrupt_download(backend, url, size):
    async with AsyncHttpClient(timeout=60, max_attempts=2) as client:
        with TestCase().assertRaises(HttpClientError) as error:
            async with client.stream("GET", url, max_response_bytes=CHUNK) as reply:
                async for _ in reply.body:
                    pass
        assert error.exception.kind == "too_large" and error.exception.attempts == 1
        await idle(backend)

        started = asyncio.Event()

        async def read():
            async with client.stream("GET", url, max_response_bytes=size) as reply:
                async for chunk in reply.body:
                    assert 0 < len(chunk) < size
                    started.set()
                    await asyncio.Event().wait()

        async with asyncio.TaskGroup() as group:
            reader = group.create_task(read())
            await asyncio.wait_for(started.wait(), 60)
            reader.cancel()
        assert reader.cancelled()
    await idle(backend)


async def idle(backend):
    async with asyncio.timeout(10):
        while any(backend.scratch.iterdir()):
            await asyncio.sleep(0.01)
    assert not backend.queued and backend.db.engine.pool.checkedout() == 0


async def streams(backend, mib, digest):
    name = f"clients-{mib}"
    size = mib * CHUNK
    async with serve(backend) as address, ClientSession(address) as http:
        url = f"{address}/results/{name}"
        with patch.object(backend.store, "put_file", wraps=backend.store.put_file) as save:
            await cancel_upload(backend, http, url, name)
            save.assert_not_called()
            # Alternate the first writer. The second client replays the same request.
            first = None
            order = ("sync", "async") if mib == 64 else ("async", "sync")
            for mode in order:
                sync = mode == "sync"
                if sync:
                    task = await asyncio.to_thread(sync_put, url, mib)
                else:
                    task = await async_put(url, mib)
                await wait(http, task)
                await forget(http, task)
                row = await backend.result(name)
                if first is None:
                    first = row.object_key
                    await interrupt_download(backend, url, size)
                assert row.object_key == first and (row.size_bytes, row.digest) == (size, digest)
                save.assert_called_once()
                if sync:
                    await asyncio.to_thread(sync_get, url, size, digest)
                else:
                    await async_get(url, size, digest)
                await idle(backend)
                print(mode, name, size, digest)
    return name
