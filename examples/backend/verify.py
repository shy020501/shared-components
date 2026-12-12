"""Isolated HTTP exercise against temporary file SQLite."""

import asyncio
from pathlib import Path
from tempfile import TemporaryDirectory

from backend import migrate, open_backend
from checks import basic, check_lock
from failures import failures
from shared_database import Database
from sqlalchemy import URL


async def main():
    with TemporaryDirectory() as folder:
        root = Path(folder)
        db = Database(URL.create("sqlite+aiosqlite", database=str(root / "test.db")))
        try:
            await migrate(db)
            async with open_backend(db, root) as backend:
                await basic(backend)
            await failures(db, root, {"basic", "empty"})
        finally:
            await db.close()


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("assertions required")
    check_lock()
    asyncio.run(main())
    print("File SQLite and HTTP checks passed")
