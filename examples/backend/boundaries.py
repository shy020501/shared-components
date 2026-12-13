"""Regression probes for HTTP error handling and cancelled shutdown."""

import asyncio
import gzip
import os
import threading
from functools import partial
from unittest import TestCase
from unittest.mock import patch

from aiohttp import ClientConnectionError, ClientPayloadError, ClientSession, web
from api import serve
from backend import file_io, open_backend
from checks import audit, check_result, client, put, wait


async def encoding(backend, http):
    before = set(backend.objects.iterdir())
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
        assert set(backend.objects.iterdir()) == before
        assert not list(backend.scratch.iterdir())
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
            # Pause the real Storage copy with its input already open, just
            # before creating the temporary object. A premature recovery can
            # unlink the input name and still leave this FD readable.
            original = os.open
            source_fd = None

            def gated_open(path, flags, mode=0o777, *, dir_fd=None):
                nonlocal source_fd
                if flags & os.O_CREAT and str(path).startswith(".shared-storage-"):
                    assert source_fd is not None and os.fstat(source_fd).st_size == len(b"sample")
                    entered.set()
                    assert resume.wait(10)
                fd = original(path, flags, mode, dir_fd=dir_fd)
                if dir_fd is not None and os.path.samestat(
                    os.fstat(dir_fd), backend.scratch.stat()
                ):
                    source_fd = fd
                return fd

            async with client(backend) as http:
                with patch("os.open", gated_open):
                    task = await put(http, "shutdown")
                    assert await asyncio.to_thread(entered.wait, 10)
                started.set_result((backend, task))

    closing = asyncio.create_task(owner())
    try:
        async with asyncio.timeout(10):
            backend, task = await started
            pending = await backend.lookup("shutdown")
            assert pending.state == "writing"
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
    assert (await backend.lookup("shutdown")).state == "failed"
    assert not backend.store.exists(pending.object_key)
    async with open_backend(db, root) as reopened, client(reopened) as http:
        assert (await reopened.lookup("shutdown")).state == "failed"
        await check_result(http, "shutdown", None)
        await wait(http, await put(http, "shutdown"))
        await check_result(http, "shutdown")
    expected.add("shutdown")
    async with open_backend(db, root) as reopened:
        await audit(reopened, expected)


async def http_shutdown(db, root, expected, phase):
    """Force aiohttp's real shutdown timeout while an HTTP file worker is paused."""
    entered, resume = threading.Event(), threading.Event()
    finished = threading.Event()
    stop, stopping, proceed, stopped = (asyncio.Event() for _ in range(4))
    ready = asyncio.get_running_loop().create_future()
    cleanup = web.AppRunner.cleanup

    async def timed_cleanup(runner):
        stopping.set()
        await proceed.wait()
        await cleanup(runner)
        stopped.set()

    async def owner():
        async with open_backend(db, root) as backend, serve(backend) as address:
            ready.set_result((backend, address))
            await stop.wait()

    async def pause_io(function, *args):
        if phase == "read" and function.__name__ != "read":
            return await file_io(function, *args)

        def blocked():
            entered.set()
            assert resume.wait(10)
            result = function(*args)
            assert backend.scratch.is_dir()
            finished.set()
            return result

        return await file_io(blocked)

    async def request(http):
        if phase == "write":
            call = http.put("/results/pending", data=b"sample")
        else:
            call = http.get("/results/basic")
        async with call as response:
            await response.read()

    # Keep the listener open briefly after shutdown begins so a late request
    # reaches the admission guard. Do not substitute a fake network server.
    with (
        patch.object(web.AppRunner, "cleanup", timed_cleanup),
        patch("api.web.AppRunner", partial(web.AppRunner, shutdown_timeout=0.05)),
        patch("api.file_io", pause_io),
    ):
        closing = asyncio.create_task(owner())
        backend, address = await asyncio.wait_for(ready, 10)
        async with ClientSession(address) as http:
            transfer = asyncio.create_task(request(http))
            try:
                async with asyncio.timeout(10):
                    assert await asyncio.to_thread(entered.wait, 10)
                    stop.set()
                    await stopping.wait()
                    async with http.get("/tasks/late") as late:
                        late_status = late.status
                    proceed.set()
                    await stopped.wait()
                    for _ in range(2):
                        closing.cancel()
                        done, _ = await asyncio.wait({closing}, timeout=0.05)
                        assert not done and backend.scratch.is_dir()
                        with TestCase().assertRaises(BlockingIOError):
                            async with open_backend(db, root):
                                raise AssertionError("unlocked while HTTP I/O was active")
                    assert late_status == 503
            finally:
                stop.set()
                proceed.set()
                resume.set()
                _, outcome = await asyncio.gather(closing, transfer, return_exceptions=True)

    assert finished.is_set() and isinstance(outcome, (ClientConnectionError, ClientPayloadError))
    assert closing.cancelled() and not backend.scratch.exists()
    async with open_backend(db, root) as reopened, client(reopened) as http:
        if phase == "write":
            assert await reopened.lookup("pending") is None
            await check_result(http, "pending", None)
            await wait(http, await put(http, "pending"))
            expected.add("pending")
        await check_result(http, "pending")
        await check_result(http, "basic")
    async with open_backend(db, root) as reopened:
        await audit(reopened, expected)
