"""Constructor policy, including rejections before importing optional drivers."""

import asyncio

import pytest
from shared_database import Database
from sqlalchemy import URL, text
from sqlalchemy.exc import OperationalError
from sqlalchemy.pool import AsyncAdaptedQueuePool, NullPool

from .contract import check_pool_policy

OPTIONS = [
    {"pool_size": 1},
    {"max_overflow": 0},
    {"pool_timeout": 1},
    {"pool_recycle": 1},
    {"pool_pre_ping": False},
]


@pytest.mark.parametrize(
    "url", ["sqlite+aiosqlite:///app.db", "postgresql+asyncpg://user:secret@db"]
)
@pytest.mark.parametrize(
    "name,values",
    [
        ("pooling", [None, 0, 1, "true"]),
        ("pool_size", [False, True, 0, -1, 2**31, 1.5, "1"]),
        ("max_overflow", [False, -1, 2**31, 1.0, "0"]),
        ("pool_timeout", [True, 0, -1, 2**31, float("nan"), float("inf"), "secret"]),
        ("pool_recycle", [True, 0, -1, 2**31, 0.5, "1"]),
        ("pool_pre_ping", [0, 1, "false"]),
    ],
)
def test_invalid_pool_values(url, name, values, tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    for value in values:
        with pytest.raises(ValueError, match=name) as error:
            Database(url, **{name: value})
        assert "secret" not in str(error.value)
        assert error.value.__context__ is None
    assert not list(tmp_path.iterdir())


@pytest.mark.parametrize("options", OPTIONS)
def test_disabled_pool_rejects_all_tuning(options):
    for url in ("sqlite+aiosqlite:///app.db", "postgresql+asyncpg://"):
        with pytest.raises(ValueError, match="pooling"):
            Database(url, pooling=False, **options)


@pytest.mark.parametrize(
    "target",
    [
        "sqlite+aiosqlite://",
        "sqlite+aiosqlite:///:memory:",
        "sqlite+aiosqlite:///file::memory:?uri=true",
        URL.create("sqlite+aiosqlite", database="file:db", query={"uri": "1", "mode": "memory"}),
    ],
)
@pytest.mark.parametrize("options", [*OPTIONS, {"pooling": False}])
def test_memory_pool_is_fixed(target, options):
    with pytest.raises(ValueError, match="In-memory"):
        Database(target, **options)


@pytest.mark.parametrize("name", ["poolclass", "pool", "hide_parameters", "connect_args", "echo"])
def test_no_engine_passthrough(name):
    with pytest.raises(TypeError):
        Database("sqlite+aiosqlite:///app.db", **{name: False})


def test_pool_defaults_and_boundaries(tmp_path):
    url = URL.create("sqlite+aiosqlite", database=str(tmp_path / "app.db"))
    default = Database(url)
    memory = Database("sqlite+aiosqlite://", pooling=True)
    maximum = 2**31 - 1
    tuned = Database(
        url, pool_size=maximum, pool_timeout=maximum, max_overflow=maximum, pool_recycle=maximum
    )
    disabled = Database(url, pooling=False, pool_size=None)
    for db, size, timeout in ((default, 5, 30), (memory, 1, 1), (tuned, maximum, maximum)):
        pool = db.engine.pool
        assert isinstance(pool, AsyncAdaptedQueuePool)
        assert (pool.size(), pool.timeout()) == (size, timeout)
        assert pool.checkedin() == pool.checkedout() == 0
    assert isinstance(disabled.engine.pool, NullPool)
    assert not list(tmp_path.iterdir())


@pytest.mark.parametrize("options", [{"pooling": False}, {"pool_pre_ping": True}])
def test_file_uri_pool_policy(tmp_path, monkeypatch, options):
    monkeypatch.chdir(tmp_path)

    async def run():
        db = Database("sqlite+aiosqlite:///file:missing.db?uri=1&mode=rw", **options)
        try:
            with pytest.raises(OperationalError):
                async with db.engine.connect():
                    pytest.fail("opened missing file")
        finally:
            await db.close()

    asyncio.run(run())
    assert not list(tmp_path.iterdir())


def test_physical_connections(tmp_path):
    url = URL.create("sqlite+aiosqlite", database=str(tmp_path / "app.db"))
    asyncio.run(check_pool_policy(url))


@pytest.mark.parametrize(
    "options", [{"pooling": False}, {"pool_size": 1, "max_overflow": 0, "pool_pre_ping": True}]
)
def test_policy_keeps_rollback_and_parameter_hiding(tmp_path, options, caplog):
    async def run():
        db = Database(URL.create("sqlite+aiosqlite", database=str(tmp_path / "app.db")), **options)
        try:
            with pytest.raises(OperationalError) as error:
                async with db.transaction() as session:
                    await session.execute(text("CREATE TABLE partial (id INTEGER)"))
                    await session.execute(
                        text("SELECT * FROM missing WHERE id=:id"), {"id": "secret"}
                    )
            assert "secret" not in str(error.value) and "secret" not in caplog.text
            async with db.transaction() as session:
                assert await session.scalar(text("SELECT count(*) FROM sqlite_master")) == 0
        finally:
            await db.close()

    asyncio.run(run())
