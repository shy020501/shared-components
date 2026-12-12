"""Regression probes for HTTP error handling and cancelled shutdown."""

import asyncio
import gzip
import threading
from unittest import TestCase
from unittest.mock import patch

from aiohttp import ClientConnectionError, ClientPayloadError
from backend import file_io, open_backend
from checks import audit, check_result, client, put, wait


async def encoding(backend, http):
    compressed = gzip.compress(b"raw content")
    for body in (compressed, compressed[:-11]):
        with patch.object(backend, "submit", wraps=backend.submit) as submit:
            async with http.put(
                "/results/encoded", data=body, headers={"Content-Encoding": "gzip"}
            ) as response:
                assert response.status == 415
            submit.assert_not_called()
        assert await backend.lookup("encoded") is None
        await check_result(http, "encoded", None)
    await wait(http, await put(http, "encoded", compressed))
    await check_result(http, "encoded", compressed)


async def error_boundary(backend):
    marker = "synthetic-diagnostic-marker"
    loop = asyncio.get_running_loop()
    previous = loop.get_debug()
    loop.set_debug(True)
    try:
        with TestCase().assertLogs(level="ERROR") as logs:
            async with client(backend) as http:
                with patch("api.file_io", side_effect=OSError(marker)):
                    async with http.put("/results/upload", data=b"sample") as response:
                        assert response.status == 500
                        assert await response.text() == "internal error"
                assert await backend.lookup("upload") is None
                assert not list(backend.scratch.iterdir())
                await check_result(http, "upload", None)
                await wait(http, await put(http, "upload"))
                await check_result(http, "upload")

                for owner, method in ((backend, "lookup"), (backend.store, "download_to")):
                    with patch.object(owner, method, side_effect=OSError(marker)):
                        async with http.get("/results/basic") as response:
                            assert response.status == 500
                            assert await response.text() == "internal error"
                    await check_result(http, "basic")

                async def fail_read(function, *args):
                    if function.__name__ == "read":
                        raise OSError(marker)
                    return await file_io(function, *args)

                # Once headers have been sent, the only safe response to
                # a read failure is to abort the incomplete transfer.
                with patch("api.file_io", fail_read):
                    try:
                        async with http.get("/results/basic") as response:
                            assert response.status == 200
                            await response.read()
                    except (ClientPayloadError, ClientConnectionError):
                        pass
                    else:
                        raise AssertionError("accepted incomplete response")
                await check_result(http, "basic")
        assert marker not in "\n".join(logs.output)
        assert sum(line.endswith("backend request failed") for line in logs.output) == 4
    finally:
        loop.set_debug(previous)


async def cancelled_shutdown(db, root, expected):
    entered, resume = threading.Event(), threading.Event()
    loop = asyncio.get_running_loop()
    started = loop.create_future()

    async def owner():
        async with open_backend(db, root) as backend:
            write = backend.store.put_file

            def blocked(key, source):
                entered.set()
                assert resume.wait(10)
                write(key, source)

            async with client(backend) as http:
                with patch.object(backend.store, "put_file", blocked):
                    task = await put(http, "shutdown")
                    assert await asyncio.to_thread(entered.wait, 10)
                started.set_result((backend, task))

    closing = asyncio.create_task(owner())
    try:
        async with asyncio.timeout(10):
            backend, task = await started
            while not backend.tasks.get(task).cancel_requested:
                await asyncio.sleep(0)
            for _ in range(2):
                closing.cancel()
                await asyncio.sleep(0)
                assert not closing.done()
                try:
                    async with open_backend(db, root):
                        raise AssertionError("unlocked while writing")
                except BlockingIOError:
                    pass
    finally:
        resume.set()
        await asyncio.gather(closing, return_exceptions=True)
    assert closing.cancelled() and not backend.scratch.exists()
    assert backend.tasks.get(task).status == "cancelled"
    async with open_backend(db, root) as reopened, client(reopened) as http:
        await check_result(http, "shutdown", None)
        await wait(http, await put(http, "shutdown"))
        await check_result(http, "shutdown")
    expected.add("shutdown")
    async with open_backend(db, root) as reopened:
        await audit(reopened, expected)
