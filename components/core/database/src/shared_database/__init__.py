"""Async SQLAlchemy resources owned by one application event loop."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from sqlalchemy import URL, event, make_url
from sqlalchemy.exc import ArgumentError
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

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


class Database:
    """Create a lazy-connecting engine and a session factory for a trusted host URL."""

    engine: AsyncEngine
    sessions: async_sessionmaker[AsyncSession]

    def __init__(self, url: str | URL) -> None:
        parsed = _parse_url(url)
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
        """Commit on success, roll back on error and close even if commit fails."""
        async with self.sessions() as session, session.begin():
            yield session

    async def close(self) -> None:
        """Dispose the engine pool after the host has drained active sessions."""
        await self.engine.dispose()
