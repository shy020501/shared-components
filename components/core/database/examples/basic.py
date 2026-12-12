"""Run without a driver to see the installation hint, or with the sqlite extra."""

import asyncio
from importlib.util import find_spec

from shared_database import Database
from sqlalchemy import text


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
        print(value)
    finally:
        await db.close()


if __name__ == "__main__":
    asyncio.run(main())
