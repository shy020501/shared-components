"""Test migrations and recovery only on disposable databases created here."""

import argparse
import asyncio
import secrets
import shutil
import subprocess
import tempfile
from contextlib import redirect_stdout, suppress
from importlib.util import find_spec
from io import StringIO
from pathlib import Path
from unittest.mock import patch

from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from examples.basic import main as basic_example
from examples.file_pool import main as file_example
from examples.migrate import migrate
from shared_database import Database
from sqlalchemy import URL, Connection, inspect, select, text
from tests.contract import (
    Base,
    check_commit_interruption,
    check_disposal,
    check_pool_policy,
    check_transactions,
    notes,
)


def check_schema(connection: Connection, expected: set[str]) -> None:
    assert set(inspect(connection).get_table_names()) == expected
    if "notes" in expected:
        context = MigrationContext.configure(connection)
        assert context.get_current_revision() == "001_notes"
        assert compare_metadata(context, Base.metadata) == []
    elif "alembic_version" in expected:
        assert MigrationContext.configure(connection).get_current_revision() is None


async def check_postgres_cancellation(db: Database) -> None:
    """Cancel a server-side query and verify rollback from another session."""
    backend = asyncio.get_running_loop().create_future()

    async def request():
        async with db.transaction() as session:
            await session.execute(notes.insert().values(title="discard"))
            backend.set_result(await session.scalar(text("SELECT pg_backend_pid()")))
            await session.execute(text("SELECT pg_sleep(30)"))

    async def wait_for_query():
        pid = await backend
        # Use a new snapshot on each poll.
        while True:
            async with db.sessions() as observer:
                waiting = await observer.scalar(
                    text("SELECT wait_event FROM pg_stat_activity WHERE pid = :pid"), {"pid": pid}
                )
            if waiting == "PgSleep":
                return
            await asyncio.sleep(0.02)

    task = asyncio.create_task(request())
    try:
        await asyncio.wait_for(wait_for_query(), timeout=5)
    finally:
        task.cancel()
        with suppress(asyncio.CancelledError):
            await task
    assert task.cancelled()
    assert db.engine.pool.checkedout() == 0
    async with db.sessions() as session:
        titles = await session.scalars(select(notes.c.title).order_by(notes.c.id))
        assert titles.all() == ["saved", "recovered"]


async def apply(url: URL) -> None:
    await check_pool_policy(url)
    db = Database(url)
    try:
        async with db.engine.connect() as connection:
            await connection.run_sync(check_schema, set())

        # Simulate a deployment that fails after DDL, before the outer commit.
        try:
            async with db.engine.begin() as connection:
                await connection.run_sync(migrate, Base.metadata)
                await connection.run_sync(check_schema, {"notes", "alembic_version"})
                raise InterruptedError
        except InterruptedError:
            pass

        async with db.engine.begin() as connection:
            await connection.run_sync(check_schema, set())
            await connection.run_sync(migrate, Base.metadata)
            await connection.run_sync(check_schema, {"notes", "alembic_version"})
        await check_transactions(db)
        if url.drivername == "postgresql+asyncpg":
            await check_postgres_cancellation(db)
        await check_commit_interruption(db)
        await check_disposal(db)
    finally:
        await db.close()


async def revert(url: URL) -> None:
    db = Database(url)
    try:
        async with db.transaction() as session:
            titles = await session.scalars(select(notes.c.title).order_by(notes.c.id))
            assert titles.all() == ["saved", "recovered"]
            if url.drivername == "postgresql+asyncpg":
                print("PostgreSQL", await session.scalar(text("SHOW server_version")))
        async with db.engine.begin() as connection:
            await connection.run_sync(migrate, Base.metadata, downgrade=True)
        async with db.engine.connect() as connection:
            await connection.run_sync(check_schema, {"alembic_version"})
        await check_disposal(db)
    finally:
        await db.close()


def postgres(work: Path) -> None:
    project = "sc14-database-" + secrets.token_hex(8)
    print("Compose project", project, flush=True)
    shutil.copyfile(Path(__file__).with_name("compose.yaml"), work / "compose.yaml")
    (work / "empty").mkdir()
    password = secrets.token_hex(32)
    secret = work / "password"
    secret.write_text(password, encoding="ascii")
    # The parent is private. Only the container's non-root user needs this mount.
    secret.chmod(0o444)

    def compose(*args: str) -> str:
        result = subprocess.run(
            ["docker", "compose", "-p", project, "-f", "compose.yaml", *args],
            cwd=work,
            check=True,
            stdout=subprocess.PIPE,
            text=True,
        )
        return result.stdout.strip()

    def url() -> URL:
        address, port = compose("port", "db", "5432").rsplit(":", 1)
        assert address == "127.0.0.1"
        return URL.create(
            "postgresql+asyncpg",
            username="postgres",
            password=password,
            host=address,
            port=int(port),
            database="postgres",
        )

    try:
        compose("build", "db")
        compose("up", "-d", "--wait", "--wait-timeout", "90")
        assert int(compose("exec", "-T", "db", "id", "-u")) != 0
        asyncio.run(apply(url()))
        compose("up", "-d", "--force-recreate", "--wait", "--wait-timeout", "90")
        asyncio.run(revert(url()))
    finally:
        compose("down", "--volumes", "--rmi", "all")


def check_sqlite_examples(work: Path) -> None:
    # Only the file example needs a writable temporary directory.
    output = StringIO()
    with patch.object(tempfile, "tempdir", str(work / "missing")), redirect_stdout(output):
        asyncio.run(basic_example())
    assert output.getvalue() == "42\n"

    output = StringIO()
    with redirect_stdout(output):
        asyncio.run(file_example())
    assert output.getvalue() == "42\n"


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("backend", choices=["sqlite", "postgresql"])
    backend = parser.parse_args().backend
    if not __debug__:
        parser.error("checks require assertions")
    other = "asyncpg" if backend == "sqlite" else "aiosqlite"
    if find_spec(other) is not None:
        parser.error(f"expected a clean environment without {other}")
    with tempfile.TemporaryDirectory() as directory:
        work = Path(directory)
        if backend == "sqlite":
            check_sqlite_examples(work)
            url = URL.create("sqlite+aiosqlite", database=str(work / "test.db"))
            asyncio.run(apply(url))
            asyncio.run(revert(url))
        else:
            postgres(work)
    print(
        backend,
        "pool policies, transactions, disposal, migration rollback, upgrade and downgrade passed",
    )


if __name__ == "__main__":
    main()
