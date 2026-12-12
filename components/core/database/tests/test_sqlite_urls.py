"""SQLite URL semantics must agree with the pool's lifetime and visibility."""

import asyncio
from pathlib import Path, WindowsPath

import pytest
from shared_database import Database
from sqlalchemy import URL, event, text
from sqlalchemy.exc import InvalidRequestError, OperationalError


@pytest.mark.parametrize(
    "target",
    [
        "file:%3Amemory%3A?uri=true",
        "file:%3amemory%3a?uri=1",
        "file:ledger?vfs=memdb&uri=true",
        "file:ledger?uri=true&cache=private%26mode%3Dmemory",
        "file:ledger?uri=true&mode=memory&mode=rwc",
        "file:ledger?uri=true&uri=false",
        "file:ledger?uri=true&mode=",
        "file:ledger?uri=maybe",
        "file:ledger?mode=memory",
        "file:ledger?uri=true&mode=unknown",
        "file::memory:?uri=true&mode=rw",
        "file:ledger#other?uri=true",
        "file://server/ledger?uri=true",
        "file:?uri=true",
        URL.create("sqlite+aiosqlite", database="file:mem2?mode=memory", query={"uri": "true"}),
        URL.create("sqlite+aiosqlite", database="file:mem2?mode=memory"),
        *[
            URL.create(
                "sqlite+aiosqlite",
                database=path,
                query={"uri": "true", "mode": "memory"},
            )
            for path in ("file:ledger?mode=rwc", "file:ledger#fragment", "file:ledger\x00tail")
        ],
    ],
)
def test_ambiguous_uri_fails_before_connect(target, tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    url = "sqlite+aiosqlite:///" + target if isinstance(target, str) else target
    with pytest.raises(ValueError, match="SQLite"):
        Database(url)
    assert not list(tmp_path.iterdir())


@pytest.mark.parametrize("flag", ["", "?uri=false", "?uri=0"])
def test_file_prefix_is_literal_without_uri_mode(tmp_path, monkeypatch, flag):
    monkeypatch.chdir(tmp_path)
    db = Database("sqlite+aiosqlite:///file::memory:" + flag)
    expected = tmp_path / "file::memory:"

    @event.listens_for(db.engine.sync_engine, "do_connect")
    def inspect_driver_path(dialect, _record, args, kwargs):
        assert Path(args[0]) == expected
        assert not kwargs.get("uri")
        # Windows reserves colons in filenames. Check the original driver arguments
        # there too, then use a legal filename for the physical reconnection.
        if isinstance(expected, WindowsPath):
            return dialect.connect(str(tmp_path / "literal.db"), **kwargs)

    asyncio.run(check_reconnect(db))
    target = tmp_path / "literal.db" if isinstance(expected, WindowsPath) else expected
    assert list(tmp_path.iterdir()) == [target]


async def check_reconnect(db):
    try:
        async with db.transaction() as session:
            await session.execute(text("CREATE TABLE t (id INTEGER)"))
            await session.execute(text("INSERT INTO t VALUES (1)"))
        async with db.engine.connect() as connection:
            assert (await connection.execute(text("PRAGMA database_list"))).one()[2]
            await connection.invalidate()
        async with db.transaction() as session:
            assert await session.scalar(text("SELECT id FROM t")) == 1
    finally:
        await db.close()


def test_local_file_uri_reconnects(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    db = Database("sqlite+aiosqlite:///file:ledger.db?uri=true&mode=rwc&cache=private&timeout=2")
    asyncio.run(check_reconnect(db))
    assert list(tmp_path.iterdir()) == [tmp_path / "ledger.db"]


@pytest.mark.parametrize(
    "target",
    [
        "file::memory:?uri=1",
        "file:ledger?uri=true&mode=memory&cache=private",
        URL.create(
            "sqlite+aiosqlite", database="file:ledger", query={"uri": "true", "mode": "memory"}
        ),
    ],
)
def test_memory_uri_writes_share_state_and_guard_invalidation(target, tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)

    async def run():
        db = Database("sqlite+aiosqlite:///" + target if isinstance(target, str) else target)

        async def write():
            async with db.transaction() as session:
                await session.execute(text("CREATE TABLE IF NOT EXISTS t (id INTEGER)"))
                await session.execute(text("INSERT INTO t VALUES (2)"))

        try:
            async with db.transaction() as first:
                await first.execute(text("CREATE TABLE t (id INTEGER)"))
                await first.execute(text("INSERT INTO t VALUES (1)"))
            async with db.sessions() as reader:
                assert await reader.scalar(text("SELECT id FROM t")) == 1
                task = asyncio.create_task(write())
                _, pending = await asyncio.wait({task}, timeout=0.05)
            await task
            assert task in pending
            for _ in range(3):
                async with db.sessions() as session:
                    assert list(await session.scalars(text("SELECT id FROM t ORDER BY id"))) == [
                        1,
                        2,
                    ]
            async with db.engine.connect() as connection:
                assert not (await connection.execute(text("PRAGMA database_list"))).one()[2]
                await connection.invalidate()
            with pytest.raises(InvalidRequestError, match="connection invalidated"):
                async with db.engine.connect():
                    pytest.fail("unexpected replacement")
            assert db.engine.pool.checkedout() == 0
        finally:
            await db.close()

    asyncio.run(run())
    assert not list(tmp_path.iterdir())


@pytest.mark.parametrize("mode", ["ro", "rw"])
def test_file_uri_requires_existing_file(tmp_path, monkeypatch, mode):
    monkeypatch.chdir(tmp_path)

    async def run():
        db = Database(f"sqlite+aiosqlite:///file:missing.db?uri=true&mode={mode}")
        try:
            with pytest.raises(OperationalError):
                async with db.engine.connect():
                    pytest.fail("opened missing file")
        finally:
            await db.close()

    asyncio.run(run())
    assert not list(tmp_path.iterdir())
