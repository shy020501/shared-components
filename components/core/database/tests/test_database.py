import asyncio
import secrets
import sqlite3
from contextlib import closing

import pytest
from shared_database import Database
from sqlalchemy import URL, inspect, select, text
from sqlalchemy.exc import OperationalError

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
