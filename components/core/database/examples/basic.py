"""Run without a driver to see the installation hint, or with the sqlite extra."""

import asyncio

from shared_database import Database
from sqlalchemy import text


async def main() -> None:
    try:
        db = Database("sqlite+aiosqlite:///:memory:")
    except ModuleNotFoundError as exc:
        if exc.name != "aiosqlite":
            raise
        print("Install the sqlite extra to run SELECT 42")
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
