"""Async SQLAlchemy resources owned by one application event loop."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from sqlalchemy import URL, event, make_url
from sqlalchemy.exc import ArgumentError, InvalidRequestError
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.pool import AsyncAdaptedQueuePool, StaticPool

__all__ = ["Database"]


def _parse_url(url: str | URL) -> URL:
    try:
        parsed = make_url(url)
    except (ArgumentError, ValueError):
        # SQLAlchemy's parsing errors can include the original credentials.
        pass
    else:
        if parsed.drivername in {"sqlite+aiosqlite", "postgresql+asyncpg"}:
            return parsed
    raise ValueError("Expected a sqlite+aiosqlite or postgresql+asyncpg URL")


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

    def __init__(self, url: str | URL) -> None:
        parsed = _parse_url(url)
        if parsed.drivername == "sqlite+aiosqlite" and (
            parsed.get_dialect().get_pool_class(parsed) is StaticPool
            or parsed.database == "file::memory:"
        ):
            self.engine = _memory_engine(parsed)
        else:
            self.engine = create_async_engine(parsed, hide_parameters=True)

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
