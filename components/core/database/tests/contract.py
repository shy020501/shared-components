"""Exercise the same public contract against both real backends."""

import asyncio
from contextlib import suppress

from shared_database import Database
from sqlalchemy import URL, String, event, select, text
from sqlalchemy.exc import IntegrityError, InvalidRequestError
from sqlalchemy.exc import TimeoutError as PoolTimeout
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class Note(Base):
    __tablename__ = "notes"
    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str] = mapped_column(String(64), unique=True)


notes = Note.__table__


async def assert_closed(session: AsyncSession) -> None:
    assert not session.in_transaction()
    try:
        await session.execute(select(notes))
    except InvalidRequestError:
        return
    raise AssertionError("session still usable")


async def check_transactions(db: Database) -> None:
    pool = db.engine.pool
    assert isinstance(db.sessions, async_sessionmaker)
    async with db.sessions() as first, db.sessions() as second:
        assert isinstance(first, AsyncSession)
        assert first is not second
        await asyncio.gather(first.execute(select(notes)), second.execute(select(notes)))
        assert pool.checkedout() == 2
    assert pool.checkedout() == 0
    await assert_closed(first)
    await assert_closed(second)

    async with db.transaction() as committed:
        note = Note(title="saved")
        committed.add(note)
    assert note.title == "saved" and note.id is not None
    await assert_closed(committed)

    for error in (RuntimeError, asyncio.CancelledError):
        with suppress(error):
            async with db.transaction() as failed:
                await failed.execute(notes.insert().values(title="discard"))
                raise error()
            raise AssertionError("exception swallowed")
        await assert_closed(failed)
        assert pool.checkedout() == 0

    try:
        async with db.transaction() as duplicate:
            await duplicate.execute(notes.insert().values(title="discard"))
            await duplicate.execute(notes.insert().values(title="saved"))
    except IntegrityError:
        await assert_closed(duplicate)
    else:
        raise AssertionError("unique constraint did not propagate")
    assert pool.checkedout() == 0

    # A pending ORM write can fail in __aexit__ itself, after the body succeeded.
    try:
        async with db.transaction() as pending:
            pending.add(Note(title="saved"))
    except IntegrityError:
        await assert_closed(pending)
    else:
        raise AssertionError("commit error did not propagate")
    assert pool.checkedout() == 0

    async with db.transaction() as recovered:
        assert recovered is not committed
        assert (await recovered.scalars(select(notes.c.title))).all() == ["saved"]
        await recovered.execute(notes.insert().values(title="recovered"))
    await assert_closed(recovered)
    assert pool.checkedout() == 0


async def check_disposal(db: Database) -> None:
    pool = db.engine.pool
    assert pool.checkedout() == 0 and pool.checkedin() > 0
    await db.close()
    assert db.engine.pool is not pool
    assert pool.checkedin() == pool.checkedout() == 0
    await db.close()


async def check_commit_interruption(db: Database) -> None:
    """Reconcile by request key after cancellation, never assume a rollback."""
    title = "interrupted"

    async def write():
        async with db.transaction() as session:
            await session.execute(notes.insert().values(title=title))

    def interrupt(_connection):
        task.cancel()

    event.listen(db.engine.sync_engine, "commit", interrupt, once=True)
    task = asyncio.create_task(write())
    try:
        await task
    except asyncio.CancelledError:
        pass
    else:
        raise AssertionError("cancellation did not propagate")
    finally:
        event.remove(db.engine.sync_engine, "commit", interrupt)

    assert db.engine.pool.checkedout() == 0
    # A unique request key prevents duplicate writes even if COMMIT is still in flight.
    async with db.transaction() as session:
        saved = await session.scalar(select(notes.c.id).where(notes.c.title == title))
    if saved is None:
        with suppress(IntegrityError):
            await write()
    async with db.transaction() as session:
        matches = await session.scalars(select(notes.c.title).where(notes.c.title == title))
        assert matches.all() == [title]
        await session.execute(notes.delete().where(notes.c.title == title))


async def physical_connection(session: AsyncSession):
    connection = await session.connection()
    if connection.dialect.name == "sqlite":
        assert await session.scalar(text("PRAGMA foreign_keys")) == 1
    assert await session.scalar(text("SELECT 42")) == 42
    return (await connection.get_raw_connection()).driver_connection


async def check_pool_limit(url: URL) -> None:
    db = Database(url, pool_size=1, max_overflow=1, pool_timeout=0.15)
    pool = db.engine.pool
    try:
        assert pool.size() == 1 and pool.timeout() == 0.15
        async with db.transaction() as first:
            one = await physical_connection(first)
            async with db.transaction() as second:
                two = await physical_connection(second)
                assert one is not two and pool.checkedout() == 2
                start = asyncio.get_running_loop().time()
                try:
                    async with db.transaction() as waiting:
                        await asyncio.wait_for(waiting.connection(), timeout=5)
                except PoolTimeout:
                    assert asyncio.get_running_loop().time() - start >= 0.1
                else:
                    raise AssertionError("third checkout exceeded pool limit")
                await assert_closed(waiting)
                assert pool.checkedout() == 2
            assert await physical_connection(first) is one
        assert pool.checkedout() == 0 and pool.checkedin() == 1
        async with db.transaction() as reused:
            assert await physical_connection(reused) is two
        await check_disposal(db)
        async with db.transaction() as reopened:
            assert await physical_connection(reopened) is not two
    finally:
        await db.close()


async def check_pool_policy(url: URL) -> None:
    await check_pool_limit(url)

    db = Database(url, pool_size=1, max_overflow=0, pool_recycle=1, pool_timeout=0.15)
    try:
        async with db.transaction() as active:
            original = await physical_connection(active)
            with suppress(PoolTimeout):
                async with db.engine.connect():
                    raise AssertionError("overflow should be disabled")
            await asyncio.sleep(1.1)
            assert await physical_connection(active) is original
        async with db.transaction() as recycled:
            assert await physical_connection(recycled) is not original
        await check_disposal(db)
    finally:
        await db.close()

    db = Database(url, pool_pre_ping=True)
    try:
        async with db.transaction() as first:
            idle = await physical_connection(first)
        async with db.transaction() as healthy:
            assert await physical_connection(healthy) is idle
        # Break the idle driver connection without notifying SQLAlchemy.
        await idle.close()
        async with db.transaction() as recovered:
            assert await physical_connection(recovered) is not idle
        await check_disposal(db)
    finally:
        await db.close()

    db = Database(url, pooling=False)
    closed = []

    @event.listens_for(db.engine.sync_engine, "close")
    def record_close(connection, _record):
        closed.append(connection.driver_connection)

    try:
        async with db.transaction() as first, db.transaction() as second:
            one = await physical_connection(first)
            two = await physical_connection(second)
            assert one is not two
        assert closed == [two, one]
        await assert_closed(first)
        await assert_closed(second)
        async with db.sessions() as third:
            three = await physical_connection(third)
            assert three is not one and three is not two
        assert closed == [two, one, three]
        await db.close()
        async with db.transaction() as reopened:
            assert await physical_connection(reopened) is not three
        assert len(closed) == 4
    finally:
        await db.close()
