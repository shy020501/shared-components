import asyncio
import secrets
import sqlite3
import threading
from contextlib import closing

import pytest
from shared_database import Database
from sqlalchemy import URL, event, inspect, select, text
from sqlalchemy.exc import InvalidRequestError, OperationalError
from sqlalchemy.exc import TimeoutError as PoolTimeout

from .contract import Base, assert_closed, check_disposal, check_transactions, notes


@pytest.fixture
def url(tmp_path):
    return URL.create("sqlite+aiosqlite", database=str(tmp_path / "application.db"))


def test_public_contract(url):
    async def run():
        db = Database(url)
        try:
            async with db.engine.begin() as connection:
                await connection.run_sync(Base.metadata.create_all)
            await check_transactions(db)
            await check_disposal(db)
        finally:
            await db.close()

    asyncio.run(run())


def test_cancelled_request_and_reconnect(url):
    async def run():
        db = Database(url)
        started = asyncio.Event()

        async def request():
            async with db.transaction() as session:
                await session.execute(notes.insert().values(title="cancelled"))
                started.set()
                await asyncio.Event().wait()

        try:
            async with db.engine.begin() as connection:
                await connection.run_sync(Base.metadata.create_all)
            task = asyncio.create_task(request())
            await asyncio.wait_for(started.wait(), timeout=5)
            task.cancel()
            with pytest.raises(asyncio.CancelledError):
                await task
            await check_disposal(db)
            async with db.transaction() as session:
                assert await session.scalar(select(notes.c.title)) is None
            await assert_closed(session)
        finally:
            await db.close()

    asyncio.run(run())


def test_sqlite_ddl_rollback_and_foreign_keys(url):
    async def run():
        db = Database(url)
        try:
            with pytest.raises(RuntimeError):
                async with db.transaction() as session:
                    assert await session.scalar(text("PRAGMA foreign_keys")) == 1
                    await session.execute(text("CREATE TABLE partial (id INTEGER)"))
                    raise RuntimeError
            async with db.engine.connect() as connection:
                assert await connection.run_sync(lambda c: inspect(c).get_table_names()) == []
        finally:
            await db.close()

    asyncio.run(run())


def test_lazy_connection_and_no_schema_changes(url, tmp_path):
    async def run():
        db = Database(url)
        try:
            assert not list(tmp_path.iterdir())
            async with db.transaction() as session:
                assert await session.scalar(text("SELECT 1")) == 1
        finally:
            await db.close()

    asyncio.run(run())
    with closing(sqlite3.connect(url.database)) as connection:
        assert connection.execute("SELECT name FROM sqlite_master").fetchall() == []


def test_parameters_hidden(url, caplog):
    value = secrets.token_hex()

    async def run():
        db = Database(url)
        try:
            with pytest.raises(OperationalError) as error:
                async with db.transaction() as session:
                    await session.execute(text("SELECT * FROM missing WHERE id=:id"), {"id": value})
            assert value not in str(error.value)
            assert value not in caplog.text
        finally:
            await db.close()

    asyncio.run(run())


@pytest.mark.parametrize("prefix", ["sqlite:///", "unknown://", "postgresql+asyncpg://host:"])
def test_invalid_url_without_input_echo(prefix):
    value = secrets.token_hex()
    with pytest.raises(ValueError) as error:
        Database(prefix + value)
    assert value not in str(error.value)
    assert error.value.__context__ is None


def test_cancellation_during_commit_does_not_prove_rollback(url):
    async def run():
        db = Database(url)
        committing = asyncio.Event()

        async def write():
            async with db.transaction() as session:
                await session.execute(notes.insert().values(title="check-before-retry"))

        try:
            async with db.engine.begin() as connection:
                await connection.run_sync(Base.metadata.create_all)
            event.listen(db.engine.sync_engine, "commit", lambda connection: committing.set())

            # Keep SQLite's COMMIT pending until the request has been cancelled.
            with closing(sqlite3.connect(url.database)) as reader:
                reader.execute("BEGIN")
                reader.execute("SELECT * FROM notes").fetchall()
                task = asyncio.create_task(write())
                await asyncio.wait_for(committing.wait(), timeout=5)
                task.cancel()
                reader.rollback()
                with pytest.raises(asyncio.CancelledError):
                    await task

            assert db.engine.pool.checkedout() == 0
            async with db.transaction() as session:
                assert await session.scalar(select(notes.c.title)) == "check-before-retry"
            await check_disposal(db)
        finally:
            await db.close()

    asyncio.run(run())


@pytest.mark.parametrize(
    "database", [":memory:", "", "file::memory:?uri=true", "file:notes?mode=memory&uri=true"]
)
@pytest.mark.parametrize("entry", ["transaction", "sessions", "engine"])
def test_memory_waits_for_committed_data(database, entry):
    async def run():
        db = Database("sqlite+aiosqlite:///" + database)
        started = asyncio.Event()

        async def read():
            open_context = {
                "transaction": db.transaction,
                "sessions": db.sessions,
                "engine": db.engine.connect,
            }[entry]
            started.set()
            async with open_context() as resource:
                return await resource.scalar(select(notes.c.title))

        try:
            async with db.engine.begin() as connection:
                await connection.run_sync(Base.metadata.create_all)
            async with db.transaction() as writer:
                await writer.execute(notes.insert().values(title="saved"))
                task = asyncio.create_task(read())
                await asyncio.wait_for(started.wait(), timeout=5)
                _, pending = await asyncio.wait({task}, timeout=0.05)
            assert await task == "saved"
            assert task in pending
            await check_disposal(db)
        finally:
            await db.close()

    asyncio.run(run())


def test_memory_reentry_timeout_and_cancelled_waiter_preserve_write():
    async def run():
        db = Database("sqlite+aiosqlite:///:memory:")
        waiting = asyncio.Event()

        async def wait_for_session():
            async with db.sessions() as session:
                waiting.set()
                await session.execute(select(notes))

        try:
            async with db.engine.begin() as connection:
                await connection.run_sync(Base.metadata.create_all)
            async with db.transaction() as writer:
                await writer.execute(notes.insert().values(title="saved"))
                with pytest.raises(PoolTimeout):
                    async with db.engine.connect():
                        pytest.fail("connection already in use")
                task = asyncio.create_task(wait_for_session())
                await asyncio.wait_for(waiting.wait(), timeout=5)
                task.cancel()
                with pytest.raises(asyncio.CancelledError):
                    await task
            async with db.sessions() as session:
                assert await session.scalar(select(notes.c.title)) == "saved"
            await check_disposal(db)
        finally:
            await db.close()

    asyncio.run(run())


@pytest.mark.parametrize(
    "memory", [":memory:", "file::memory:?uri=true", "file:notes?mode=memory&uri=true", None]
)
def test_cancel_running_query_invalidates_connection(url, memory):
    async def run():
        db = Database("sqlite+aiosqlite:///" + memory if memory else url)
        loop = asyncio.get_running_loop()
        running = asyncio.Event()
        release = threading.Event()
        invalidated = asyncio.Event()

        # Signal from the SQLite worker thread, after the query has started.
        def wait_for_cancel():
            loop.call_soon_threadsafe(running.set)
            return int(release.wait(timeout=5))

        @event.listens_for(db.engine.sync_engine, "connect")
        def register(connection, _):
            connection.create_function("wait_for_cancel", 0, wait_for_cancel)

        @event.listens_for(db.engine.sync_engine, "invalidate")
        def on_invalidate(*_):
            invalidated.set()

        async def read():
            async with db.transaction() as session:
                await session.scalar(text("SELECT wait_for_cancel()"))

        try:
            async with db.engine.begin() as connection:
                await connection.run_sync(Base.metadata.create_all)
                await connection.execute(notes.insert().values(title="before"))
            async with db.sessions() as session:
                assert await session.scalar(select(notes.c.title)) == "before"
            task = asyncio.create_task(read())
            await asyncio.wait_for(running.wait(), timeout=5)
            task.cancel()
            release.set()
            with pytest.raises(asyncio.CancelledError):
                await task
            assert invalidated.is_set()
            assert db.engine.pool.checkedout() == 0
            if memory:
                for open_context in (db.transaction, db.sessions, db.engine.connect):
                    with pytest.raises(InvalidRequestError, match="connection invalidated"):
                        async with open_context() as resource:
                            await resource.scalar(text("SELECT 1"))
                assert db.engine.pool.checkedout() == 0
                await db.close()
                db = Database("sqlite+aiosqlite:///:memory:")
                async with db.engine.begin() as connection:
                    assert await connection.run_sync(lambda c: inspect(c).get_table_names()) == []
                    await connection.run_sync(Base.metadata.create_all)
            async with db.transaction() as session:
                assert await session.scalar(select(notes.c.title)) == (None if memory else "before")
                await session.execute(notes.insert().values(title="after"))
            await check_disposal(db)
        finally:
            release.set()
            await db.close()

    asyncio.run(run())


@pytest.mark.parametrize("error", [RuntimeError, asyncio.CancelledError])
def test_memory_first_connect_failure_and_normal_close_allow_reconnect(error):
    async def run():
        db = Database("sqlite+aiosqlite:///:memory:")

        @event.listens_for(db.engine.sync_engine, "do_connect", once=True)
        def fail_first(*_):
            raise error()

        try:
            with pytest.raises(error):
                async with db.engine.connect():
                    pytest.fail("first connection should fail")
            async with db.engine.begin() as connection:
                await connection.run_sync(Base.metadata.create_all)
            await db.close()
            async with db.engine.connect() as connection:
                assert await connection.run_sync(lambda c: inspect(c).get_table_names()) == []
            await check_disposal(db)
        finally:
            await db.close()

    asyncio.run(run())


def test_memory_soft_invalidation_blocks_empty_replacement():
    async def run():
        db = Database("sqlite+aiosqlite:///:memory:")
        try:
            async with db.engine.connect() as connection:
                raw = await connection.get_raw_connection()
                raw.invalidate(soft=True)
            with pytest.raises(InvalidRequestError, match="connection invalidated"):
                async with db.engine.connect():
                    pytest.fail("unexpected replacement")
            assert db.engine.pool.checkedout() == 0
        finally:
            await db.close()

    asyncio.run(run())
