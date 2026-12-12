"""PostgreSQL-only probes. The service itself has no driver hooks."""

import asyncio
import os
import signal

import asyncpg
from backend import Backend, open_backend
from checks import audit, check_result, client, forget, put, wait
from sqlalchemy import event, text


def crash():
    assert os.getpid() != 1
    print("SIGKILL", flush=True)
    os.kill(os.getpid(), signal.SIGKILL)


class Connection(asyncpg.Connection):
    # Intercept only the publishing COMMIT at the driver boundary. Let the
    # server finish, then withhold the acknowledgement from SQLAlchemy.
    after_commit = None

    async def execute(self, query, *args, **kwargs):
        answer = await super().execute(query, *args, **kwargs)
        if query == "COMMIT;" and self.after_commit:
            callback, self.after_commit = self.after_commit, None
            await callback()
        return answer


def instrument(db):
    @event.listens_for(db.engine.sync_engine, "do_connect")
    def set_driver(dialect, record, args, params):
        params["connection_class"] = Connection


async def install_probe(db):
    # Delay one particular COMMIT inside PostgreSQL, after the body returns.
    async with db.transaction() as session:
        await session.execute(
            text("""
            CREATE FUNCTION delay_publish() RETURNS trigger LANGUAGE plpgsql AS $$
            BEGIN PERFORM pg_sleep(3); RETURN NEW; END;
            $$
        """)
        )
        await session.execute(
            text("""
            CREATE CONSTRAINT TRIGGER slow_commit AFTER UPDATE ON uploads
            DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
            WHEN (NEW.request_id = 'inflight' AND NEW.state = 'complete')
            EXECUTE FUNCTION delay_publish()
        """)
        )


class Probe(Backend):
    def __init__(self, db, root):
        super().__init__(db, root)
        self.seen = asyncio.Event()
        self.retrying = False
        self.pid = None

    async def publish(self, session, request_id, key):
        await super().publish(session, request_id, key)
        if self.retrying:
            return
        if request_id in {"body", "inflight"}:
            self.pid = await session.scalar(text("SELECT pg_backend_pid()"))
            if request_id == "body":
                await session.execute(text("SELECT pg_sleep(30)"))
        if request_id in {"lost", "ack", "durable"}:

            async def intercept():
                self.seen.set()
                if request_id == "durable":
                    crash()
                if request_id == "lost":
                    raise ConnectionError("commit acknowledgement lost")
                await asyncio.Event().wait()

            raw = await (await session.connection()).get_raw_connection()
            raw.driver_connection.after_commit = intercept


async def wait_for_sleep(backend, query):
    async with asyncio.timeout(10):
        while True:
            if backend.pid:
                async with backend.db.sessions() as session:
                    active = await session.scalar(
                        text("""
                        SELECT query FROM pg_stat_activity
                        WHERE pid = :pid AND wait_event = 'PgSleep'
                    """),
                        {"pid": backend.pid},
                    )
                if active and active.startswith(query):
                    return
            await asyncio.sleep(0.01)


async def commit_cases(db, root, expected):
    async with open_backend(db, root, Probe) as backend, client(backend) as http:
        for name in ("body", "inflight", "lost", "ack"):
            backend.pid = None
            backend.seen.clear()
            task = await put(http, name)
            if name in {"body", "inflight"}:
                await wait_for_sleep(backend, "SELECT" if name == "body" else "COMMIT")
                await check_result(http, name, None)
            else:
                await asyncio.wait_for(backend.seen.wait(), 10)
            if name == "lost":
                await wait(http, task)
            else:
                assert backend.cancel(task)
                await wait(http, task, "cancelled")

            await forget(http, task)
            row = await backend.lookup(name)
            if name == "body":
                assert row.state == "failed"
            if name in {"lost", "ack"}:
                assert row.state == "complete"
            assert row.state in {"complete", "failed"}
            print(name, "fresh session:", row.state, flush=True)
            if row.state == "complete":
                await check_result(http, name)
                saved = row.object_key
            else:
                await check_result(http, name, None)
                assert row.object_key is None
                saved = None
            # No more faults on a retry, even when the first COMMIT rolled back.
            backend.retrying = True
            await wait(http, await put(http, name))
            await check_result(http, name)
            backend.retrying = False
            if saved:
                assert (await backend.lookup(name)).object_key == saved
            expected.add(name)
            await audit(backend, expected)
