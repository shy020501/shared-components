"""Isolated HTTP exercise against temporary file SQLite."""

import asyncio
import hashlib
import multiprocessing
import os
import signal
from pathlib import Path
from tempfile import TemporaryDirectory

from backend import Backend, database, migrate, open_backend
from checks import audit, basic, check_lock, check_result, client, forget, put, wait
from failures import failures
from sqlalchemy import URL, event
from streams import payload, streams


def sqlite(root):
    return database(URL.create("sqlite+aiosqlite", database=str(root / "test.db")))


class SQLiteProbe(Backend):
    async def publish(self, session, request_id, key):
        await super().publish(session, request_id, key)
        if request_id == "lost":

            @event.listens_for(session.sync_session, "after_commit")
            def lose_reply(_):
                self.lost = True
                raise ConnectionError("commit acknowledgement lost")

        if request_id == "crash":
            # File verified, UPDATE not yet committed.
            os.kill(os.getpid(), signal.SIGKILL)


async def interrupt(root):
    db = sqlite(root)
    try:
        async with open_backend(db, root, SQLiteProbe) as backend, client(backend) as http:
            await wait(http, await put(http, "crash"))
    finally:
        await db.close()


async def recovery(db, root, expected):
    async with open_backend(db, root, SQLiteProbe) as backend, client(backend) as http:
        task = await put(http, "lost")
        await wait(http, task)
        assert backend.lost
        await forget(http, task)
        key = (await backend.result("lost")).object_key
    pool = db.engine.pool
    await db.close()
    assert pool.checkedout() == pool.checkedin() == 0
    child = multiprocessing.get_context("spawn").Process(target=crash_writer, args=(root,))
    child.start()
    try:
        child.join(30)
        assert child.exitcode == -signal.SIGKILL, child.exitcode
    finally:
        if child.is_alive():
            child.kill()
            child.join()
        child.close()

    pending = await backend.lookup("crash")
    assert pending.state == "writing" and backend.store.exists(pending.object_key)
    async with open_backend(db, root) as reopened, client(reopened) as http:
        assert not reopened.store.exists(pending.object_key)
        await check_result(http, "crash", None)
        await check_result(http, "lost")
        for name in ("lost", "crash"):
            await wait(http, await put(http, name))
            await check_result(http, name)
        assert (await reopened.result("lost")).object_key == key
        assert (await reopened.result("crash")).object_key != pending.object_key
        await audit(reopened, expected | {"lost", "crash"})
    print("SQLite lost commit reply and SIGKILL recovery passed")


def crash_writer(root):
    asyncio.run(interrupt(root))


async def main():
    with TemporaryDirectory() as folder:
        root = Path(folder)
        db = sqlite(root)
        try:
            await migrate(db)
            async with open_backend(db, root) as backend:
                await basic(backend)
            expected = {"basic", "empty"}
            await failures(db, root, expected)
            await recovery(db, root, expected)
            async with open_backend(db, root) as backend:
                digest = hashlib.sha256()
                for chunk in payload(2):
                    digest.update(chunk)
                name = await streams(backend, 2, digest.hexdigest())
                await audit(backend, expected | {"lost", "crash", name})
        finally:
            await db.close()


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("assertions required")
    check_lock()
    asyncio.run(main())
    print("File SQLite and HTTP checks passed")
