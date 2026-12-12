"""Failure injection via host methods, public storage API and real SQL."""

import asyncio
import threading
from unittest.mock import patch
from uuid import uuid4

from backend import Backend, open_backend
from boundaries import cancelled_shutdown, encoding, error_boundary, http_shutdown
from checks import audit, check_result, client, forget, put, wait
from sqlalchemy import text


class Faults(Backend):
    def __init__(self, db, root):
        super().__init__(db, root)
        self.fault = None
        self.entered = asyncio.Event()

    async def publish(self, session, request_id, key):
        await super().publish(session, request_id, key)
        if self.fault == "cancel":
            self.entered.set()
            await asyncio.Event().wait()
        if self.fault == "rollback":
            # Force an actual database constraint failure after the UPDATE.
            await session.execute(text("INSERT INTO uploads SELECT * FROM uploads"))


async def failures(db, root, expected):
    async with open_backend(db, root, Faults) as backend, client(backend) as http:
        try:
            async with open_backend(db, root):
                raise AssertionError("second writer admitted")
        except BlockingIOError:
            pass

        async def retry(name):
            await wait(http, await put(http, name))
            await check_result(http, name)
            expected.add(name)
            await audit(backend, expected)

        async def failed(name):
            await wait(http, await put(http, name), "failed")
            await check_result(http, name, None)

        # A pre-existing object has no ownership record for this request.
        collision = uuid4()
        backend.store.put(collision.hex, b"not ours")
        with patch("backend.uuid4", return_value=collision):
            await failed("collision")
        assert backend.store.get(collision.hex) == b"not ours"
        assert await backend.lookup("collision") is None
        backend.store.delete(collision.hex)
        await retry("collision")

        with patch.object(backend.store, "put_file", side_effect=OSError):
            await failed("storage")
        assert (await backend.lookup("storage")).state == "failed"
        await retry("storage")

        def corrupt(key, source):
            backend.store.put(key, b"broken")

        with patch.object(backend.store, "put_file", corrupt):
            await failed("integrity")
        await retry("integrity")

        backend.fault = "rollback"
        await failed("rollback")
        assert (await backend.lookup("rollback")).state == "failed"
        backend.fault = None
        await retry("rollback")

        backend.fault = "cancel"
        task = await put(http, "cancel")
        await asyncio.wait_for(backend.entered.wait(), 10)
        await check_result(http, "cancel", None)
        queued = await put(http, "queued")
        for target, status in ((queued, "queued"), (task, "running")):
            async with http.delete(f"/tasks/{target}/record") as response:
                assert response.status == 200 and await response.json() == {"forgotten": False}
            async with http.get(f"/tasks/{target}") as response:
                assert await response.json() == {
                    "status": status,
                    "progress": 0 if target == queued else 80,
                }
        for target in (queued, task):
            async with http.delete(f"/tasks/{target}") as response:
                assert (await response.json())["accepted"]
            await wait(http, target, "cancelled")
            await forget(http, target)
        assert await backend.lookup("queued") is None
        assert (await backend.lookup("cancel")).state == "failed"
        assert not list(backend.scratch.iterdir())
        backend.fault = None
        await retry("cancel")

        # Cancellation during the sync write cannot race with compensation.
        started = threading.Event()
        resume = threading.Event()
        save = backend.store.put_file

        def blocked(key, source):
            started.set()
            assert resume.wait(10)
            save(key, source)

        with patch.object(backend.store, "put_file", blocked):
            task = await put(http, "worker")
            try:
                assert await asyncio.to_thread(started.wait, 10)
                assert backend.cancel(task)
                await check_result(http, "worker", None)
                assert backend.tasks.get(task).status == "running"
                assert not backend.tasks.forget(task)
            finally:
                resume.set()
            await wait(http, task, "cancelled")
            await forget(http, task)
        await retry("worker")

        backend.fault = "rollback"
        # A failed reconciliation read must leave the object untouched.
        lookup = backend.lookup

        async def unavailable(request_id):
            row = await lookup(request_id)
            if row and row.state == "removing":
                raise ConnectionError
            return row

        with patch.object(backend, "lookup", unavailable):
            await wait(http, await put(http, "unavailable"), "failed")
        await check_result(http, "unavailable", None)
        row = await backend.lookup("unavailable")
        assert row.state == "removing" and backend.store.exists(row.object_key)
        backend.fault = None
        await retry("unavailable")

        # A delete may have succeeded before the caller saw an error.
        remove = backend.store.delete

        def lost_delete(key):
            assert remove(key)
            raise ConnectionError

        backend.fault = "rollback"
        with patch.object(backend.store, "delete", lost_delete):
            await failed("removed")
        row = await backend.lookup("removed")
        assert row.state == "removing" and not backend.store.exists(row.object_key)
        backend.fault = None
        await retry("removed")

        backend.fault = "rollback"
        with patch.object(backend.store, "delete", side_effect=PermissionError):
            await failed("delete")
        row = await backend.lookup("delete")
        assert row.state == "removing" and backend.store.exists(row.object_key)

    async with open_backend(db, root) as backend, client(backend) as http:
        assert not backend.store.exists(row.object_key)
        assert (await backend.lookup("delete")).state == "failed"
        await retry("delete")
        await encoding(backend, http)
        expected.add("encoded")
        await error_boundary(backend)
        expected.add("upload")
        await audit(backend, expected)

    await cancelled_shutdown(db, root, expected)
    for phase in ("write", "copy", "read"):
        await http_shutdown(db, root, expected, phase)
