"""Run with the sqlite extra and a writable temporary directory."""

import asyncio
from pathlib import Path
from tempfile import TemporaryDirectory

from shared_database import Database
from sqlalchemy import URL, text


async def main() -> None:
    with TemporaryDirectory() as directory:
        url = URL.create("sqlite+aiosqlite", database=str(Path(directory) / "example.db"))
        db = Database(url, pool_size=1, max_overflow=0, pool_timeout=0.5, pool_pre_ping=True)
        try:
            async with db.transaction() as writer:
                await writer.execute(text("CREATE TABLE sample (value INTEGER)"))
                await writer.execute(text("INSERT INTO sample VALUES (:value)"), {"value": 42})
            async with db.transaction() as reader:
                value = await reader.scalar(text("SELECT value FROM sample"))
            if value != 42:
                raise RuntimeError("Unexpected file query result")
            print(value)
        finally:
            await db.close()


if __name__ == "__main__":
    asyncio.run(main())
