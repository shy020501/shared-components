"""Single-writer, single-tenant file service. Only committed rows are public."""

import asyncio
import fcntl
import hashlib
import os
import re
import shutil
from contextlib import asynccontextmanager
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import uuid4

from shared_database import Database
from shared_storage import LocalStorage
from shared_task_manager import LocalTaskManager
from sqlalchemy import text

CHUNK = 1024 * 1024


def database(url) -> Database:
    """Bound concurrent leases for the single writer and a reader."""
    return Database(url, pool_size=2, max_overflow=0, pool_timeout=1, pool_pre_ping=True)


async def migrate(db: Database):
    """Host migration 1. Run on an empty database before serving requests."""
    async with db.transaction() as session:
        await session.execute(
            text("""
            CREATE TABLE IF NOT EXISTS uploads (
                request_id VARCHAR(64) PRIMARY KEY,
                digest CHAR(64) NOT NULL,
                size_bytes BIGINT NOT NULL CHECK (size_bytes >= 0),
                object_key CHAR(32) UNIQUE,
                state TEXT NOT NULL CHECK (state IN ('writing','removing','failed','complete')),
                CHECK ((state = 'failed') = (object_key IS NULL))
            )
        """)
        )


def fingerprint(path: Path):
    digest = hashlib.sha256()
    size = 0
    with path.open("rb") as source:
        while chunk := source.read(CHUNK):
            size += len(chunk)
            digest.update(chunk)
    return size, digest.hexdigest()


async def drain(operation):
    """Delay even repeated caller cancellation until the operation has settled."""
    worker = asyncio.create_task(operation)
    cancelled = None
    while not worker.done():
        try:
            # wait() leaves the child alone when the waiter is cancelled.
            await asyncio.wait({worker})
        except asyncio.CancelledError as exc:
            cancelled = exc
    result = worker.result()
    if cancelled is not None:
        raise cancelled
    return result


async def file_io(function, *args):
    return await drain(asyncio.to_thread(function, *args))


class Backend:
    def __init__(self, db: Database, root: Path):
        self.db = db
        self.objects = root / "objects"
        self.scratch = root / f"scratch-{uuid4().hex}"
        self.store = LocalStorage(self.objects)
        self.tasks = LocalTaskManager(max_concurrency=1)
        self.queued = {}

    async def lookup(self, request_id):
        async with self.db.sessions() as session:
            result = await session.execute(
                text("SELECT * FROM uploads WHERE request_id = :id"),
                {"id": request_id},
            )
            return result.mappings().one_or_none()

    async def result(self, request_id):
        row = await self.lookup(request_id)
        if row and row.state == "complete":
            return row
        return None

    async def reconcile(self, request_id, key):
        # A plain SELECT can see the pre-COMMIT snapshot. This conditional
        # write waits for the publisher and fences off a late publication.
        params = {"id": request_id, "key": key}
        async with self.db.transaction() as session:
            claimed = await session.scalar(
                text("""
                UPDATE uploads SET state = 'removing'
                WHERE request_id = :id AND object_key = :key
                  AND state IN ('writing', 'removing')
                RETURNING object_key
            """),
                params,
            )
        row = await self.lookup(request_id)
        if row and row.state == "complete":
            return row
        if claimed == key and row and row.state == "removing" and row.object_key == key:
            await file_io(self.store.delete, key)
            async with self.db.transaction() as session:
                await session.execute(
                    text("""
                    UPDATE uploads SET state = 'failed', object_key = NULL
                    WHERE request_id = :id AND object_key = :key AND state = 'removing'
                """),
                    params,
                )
        return None

    async def recover(self):
        # Called with exclusive access, before accepting work. The scratch
        # directory contains only this host's transient upload/download copies.
        for path in self.scratch.parent.iterdir():
            if re.fullmatch(r"scratch-[0-9a-f]{32}", path.name):
                if path.is_dir(follow_symlinks=False) and path.lstat().st_uid == os.geteuid():
                    shutil.rmtree(path)
        self.scratch.mkdir(mode=0o700)
        for path in self.objects.iterdir():
            if re.fullmatch(r"\.shared-storage-[0-9a-f]{32}\.tmp", path.name):
                if path.is_file(follow_symlinks=False) and path.lstat().st_uid == os.geteuid():
                    path.unlink()
        async with self.db.sessions() as session:
            pending = (
                await session.execute(
                    text("""
                SELECT request_id, object_key FROM uploads WHERE state IN ('writing','removing')
            """)
                )
            ).all()
        for request_id, key in pending:
            await self.reconcile(request_id, key)

    async def reserve(self, request_id, size, digest):
        row = await self.lookup(request_id)
        if row:
            if (row.size_bytes, row.digest) != (size, digest):
                raise ValueError("request content changed")
            if row.state == "complete":
                return None
            if row.object_key and await self.reconcile(request_id, row.object_key):
                return None

        key = uuid4().hex
        if self.store.exists(key):
            raise FileExistsError("object key already owned")
        async with self.db.transaction() as session:
            reserved = await session.scalar(
                text("""
                INSERT INTO uploads(request_id, size_bytes, digest, object_key, state)
                VALUES (:id, :size, :digest, :key, 'writing')
                ON CONFLICT(request_id) DO UPDATE SET object_key = :key, state = 'writing'
                WHERE uploads.state = 'failed' AND uploads.digest = :digest
                  AND uploads.size_bytes = :size
                RETURNING object_key
            """),
                {"id": request_id, "size": size, "digest": digest, "key": key},
            )
            if reserved != key:
                raise RuntimeError("request already reserved")
        return key

    def save(self, key, source, size, digest):
        self.store.put_file(key, source)
        with TemporaryDirectory(dir=self.scratch) as directory:
            copy = Path(directory) / "check"
            self.store.download_to(key, copy)
            if self.store.stat(key).size_bytes != size or fingerprint(copy) != (size, digest):
                raise OSError("integrity mismatch")

    async def publish(self, session, request_id, key):
        updated = await session.scalar(
            text("""
            UPDATE uploads SET state = 'complete'
            WHERE request_id = :id AND object_key = :key AND state = 'writing'
            RETURNING object_key
        """),
            {"id": request_id, "key": key},
        )
        if updated != key:
            raise RuntimeError("reservation lost")

    def submit(self, request_id, source, size, digest):
        async def upload(report):
            self.queued.pop(task, None)
            try:
                key = await self.reserve(request_id, size, digest)
                if key is None:
                    return request_id
                try:
                    report(10)
                    await file_io(self.save, key, source, size, digest)
                    report(80)
                    async with self.db.transaction() as session:
                        await self.publish(session, request_id, key)
                except asyncio.CancelledError:
                    await self.reconcile(request_id, key)
                    raise
                except Exception:
                    if not await self.reconcile(request_id, key):
                        raise
                return request_id
            finally:
                source.unlink(missing_ok=True)

        task = self.tasks.submit(upload)
        self.queued[task] = source
        return task

    def cancel(self, task):
        if not self.tasks.cancel(task):
            return False
        source = self.queued.pop(task, None)
        if source is not None:
            source.unlink(missing_ok=True)
        return True


@asynccontextmanager
async def open_backend(db, root, backend_type=Backend):
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    fd = os.open(root, os.O_DIRECTORY | os.O_RDONLY)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        backend = backend_type(db, root)
        await backend.recover()
        try:
            yield backend
        finally:
            try:
                await drain(backend.tasks.close())
            finally:
                shutil.rmtree(backend.scratch)
    finally:
        os.close(fd)
