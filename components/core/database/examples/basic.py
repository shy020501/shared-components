"""Run without a driver to see the installation hint, or with the sqlite extra."""

import asyncio
from importlib.util import find_spec
from pathlib import Path
from tempfile import TemporaryDirectory

from shared_database import Database
from sqlalchemy import URL, text


async def main() -> None:
    # A synchronous URL must fail even on hosts with no optional drivers.
    try:
        Database("sqlite:///:memory:")
    except ValueError:
        pass
    else:
        raise RuntimeError("Expected rejection of a synchronous URL")

    try:
        db = Database("sqlite+aiosqlite:///:memory:")
    except ModuleNotFoundError as exc:
        if exc.name != "aiosqlite" or find_spec("aiosqlite") is not None:
            raise
        print("Sync URL rejected and missing driver detected. Install the sqlite extra for SQL.")
        return
    try:
        async with db.transaction() as session:
            value = await session.scalar(text("SELECT :value"), {"value": 42})
        if value != 42:
            raise RuntimeError("Unexpected query result")
    finally:
        await db.close()

    # A file can survive connection replacement. Keep one connection and bound the wait.
    with TemporaryDirectory() as directory:
        url = URL.create("sqlite+aiosqlite", database=str(Path(directory) / "example.db"))
        db = Database(url, pool_size=1, max_overflow=0, pool_timeout=0.5, pool_pre_ping=True)
        try:
            async with db.transaction() as session:
                if await session.scalar(text("SELECT 42")) != value:
                    raise RuntimeError("Unexpected file query result")
        finally:
            await db.close()
    print(value)


if __name__ == "__main__":
    asyncio.run(main())
