"""Exercise the same public contract against both real backends."""

import asyncio
from contextlib import suppress

from shared_database import Database
from sqlalchemy import String, event, select
from sqlalchemy.exc import IntegrityError, InvalidRequestError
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
