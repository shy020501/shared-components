"""Async SQLAlchemy resources owned by one application event loop."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from urllib.parse import parse_qsl

from sqlalchemy import URL, event, make_url
from sqlalchemy.exc import ArgumentError, InvalidRequestError
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.pool import AsyncAdaptedQueuePool, NullPool

__all__ = ["Database"]


def _parse_url(url: str | URL) -> URL:
    try:
        parsed = make_url(url)
    except (ArgumentError, ValueError):
        # SQLAlchemy's parsing errors can include the original credentials.
        pass
    else:
        if parsed.drivername == "sqlite+aiosqlite" and isinstance(url, str):
            # SQLAlchemy drops blank options, which could silently disable memory mode.
            query = url.partition("?")[2]
            if any(not value for _, value in parse_qsl(query, keep_blank_values=True)):
                raise ValueError("Empty SQLite option")
        if parsed.drivername in {"sqlite+aiosqlite", "postgresql+asyncpg"}:
            return parsed
    raise ValueError("Expected a sqlite+aiosqlite or postgresql+asyncpg URL")


def _is_memory(url: URL) -> bool:
    """Classify only unambiguous SQLite targets before creating the pool."""
    name = url.database or ""
    options = url.query
    driver = {
        "timeout",
        "detect_types",
        "isolation_level",
        "check_same_thread",
        "cached_statements",
    }
    if any(not isinstance(value, str) or not value for value in options.values()):
        raise ValueError("Expected one value per SQLite option")
    uri = options.get("uri", "false")
    if uri not in ("true", "false", "1", "0"):
        raise ValueError("Invalid SQLite uri flag")
    if uri in ("false", "0"):
        # With URI processing off SQLAlchemy passes an absolute filesystem path.
        if options.keys() - driver - {"uri"} or (name.startswith("file:") and "?" in name):
            raise ValueError("SQLite URI parameters require uri=true")
        return name in ("", ":memory:")

    # SQLite interprets a second layer of URI escaping and query syntax. Keep
    # these out of the path and accept only explicit, single-valued URI options.
    path = name.removeprefix("file:")
    mode = options.get("mode")
    if (
        not name.startswith("file:")
        or not path
        or path.startswith("//")
        or any(char in path for char in "%?#\x00")
        or options.keys() - driver - {"uri", "mode", "cache"}
        or mode not in (None, "ro", "rw", "rwc", "memory")
        or options.get("cache") not in (None, "shared", "private")
        or (path == ":memory:" and mode not in (None, "memory"))
    ):
        raise ValueError("Unsupported SQLite file URI")
    return path == ":memory:" or mode == "memory"


def _memory_engine(url: URL) -> AsyncEngine:
    # StaticPool can lend the same connection to overlapping transactions.
    engine = create_async_engine(
        url,
        hide_parameters=True,
        poolclass=AsyncAdaptedQueuePool,
        pool_size=1,
        max_overflow=0,
        pool_timeout=1,
    )
    lost = False

    @event.listens_for(engine.sync_engine, "checkout")
    def mark_used(_connection, record, _proxy):
        record.record_info["shared_database_checked_out"] = True

    @event.listens_for(engine.sync_engine, "invalidate")
    @event.listens_for(engine.sync_engine, "soft_invalidate")
    def mark_lost(_connection, record, _error):
        nonlocal lost
        if record.record_info.get("shared_database_checked_out"):
            lost = True

    @event.listens_for(engine.sync_engine, "do_connect")
    def guard_reconnect(_dialect, _record, _args, _kwargs):
        # An invalidated connection may have held the entire database. A normal
        # dispose, in contrast, deliberately starts a new in-memory lifetime.
        if lost:
            raise InvalidRequestError(
                "In-memory SQLite connection invalidated. Create a new Database and restore state."
            )

    return engine


class Database:
    """Create a lazy-connecting engine and a session factory for a trusted host URL."""

    engine: AsyncEngine
    sessions: async_sessionmaker[AsyncSession]

    def __init__(
        self,
        url: str | URL,
        *,
        pooling: bool = True,
        pool_size: int | None = None,
        max_overflow: int | None = None,
        pool_timeout: float | None = None,
        pool_recycle: int | None = None,
        pool_pre_ping: bool | None = None,
    ) -> None:
        parsed = _parse_url(url)
        memory = parsed.drivername == "sqlite+aiosqlite" and _is_memory(parsed)
        if type(pooling) is not bool:
            raise ValueError("pooling must be a boolean")
        options = {
            "pool_size": pool_size,
            "max_overflow": max_overflow,
            "pool_timeout": pool_timeout,
            "pool_recycle": pool_recycle,
            "pool_pre_ping": pool_pre_ping,
        }
        supplied = {key: value for key, value in options.items() if value is not None}
        if memory:
            if not pooling or supplied:
                raise ValueError("In-memory SQLite requires its fixed pool settings")
            self.engine = _memory_engine(parsed)
        elif not pooling:
            if supplied:
                raise ValueError("Pool options require pooling=True")
            self.engine = create_async_engine(parsed, hide_parameters=True, poolclass=NullPool)
        else:
            # Reject unbounded queues, non-finite waits and implicit bool-to-int conversion.
            for name, value in supplied.items():
                if name == "pool_pre_ping":
                    valid = type(value) is bool
                elif name == "pool_timeout":
                    valid = type(value) in (int, float) and 0 < value <= 2**31 - 1
                else:
                    minimum = 0 if name == "max_overflow" else 1
                    valid = type(value) is int and minimum <= value <= 2**31 - 1
                if not valid:
                    raise ValueError(f"Invalid {name}")
            self.engine = create_async_engine(parsed, hide_parameters=True, **supplied)

        if parsed.drivername == "sqlite+aiosqlite":
            # Own BEGIN even for SQLite DDL and savepoints in legacy transaction mode.
            @event.listens_for(self.engine.sync_engine, "connect")
            def configure_sqlite(connection, _record):
                connection.isolation_level = None
                cursor = connection.cursor()
                try:
                    cursor.execute("PRAGMA foreign_keys=ON")
                finally:
                    cursor.close()

            @event.listens_for(self.engine.sync_engine, "begin")
            def begin_sqlite(connection):
                connection.exec_driver_sql("BEGIN")

        self.sessions = async_sessionmaker(
            self.engine, expire_on_commit=False, close_resets_only=False
        )

    @asynccontextmanager
    async def transaction(self) -> AsyncIterator[AsyncSession]:
        """Roll back body errors and close even when the commit outcome is unknown."""
        async with self.sessions() as session, session.begin():
            yield session

    async def close(self) -> None:
        """Dispose the engine pool after the host has drained active sessions."""
        await self.engine.dispose()
