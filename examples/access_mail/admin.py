"""A disposable, single-worker FastAPI host. Only the host assigns roles."""

import asyncio
import math
import threading
import time
from contextlib import asynccontextmanager
from dataclasses import asdict
from html import escape
from typing import Annotated

from fastapi import Depends, FastAPI, HTTPException, Path, Request
from fastapi.responses import JSONResponse
from shared_authentication import Attempt, User, create_auth, metadata
from shared_authorization import Authorizer
from shared_notification_email import Email, Sender
from sqlalchemy import Column, Integer, MetaData, String, Table, select, update
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

schema = MetaData()
members = Table(
    "members",
    schema,
    Column("user_id", Integer, primary_key=True),
    Column("org", String, nullable=False),
    Column("role", String, nullable=False),
)
requests = Table(
    "requests",
    schema,
    Column("id", Integer, primary_key=True),
    Column("org", String, nullable=False),
    Column("owner", Integer, nullable=False),
    Column("title", String, nullable=False),
    Column("approved_by", Integer),
)


class LoginLimiter:
    """Reserve both keys through password verification in this one event loop."""

    def __init__(self):
        self.lock = asyncio.Lock()
        self.failures = {}

    @asynccontextmanager
    async def attempt(self, identifier, ip, *, window_seconds, identifier_limit, ip_limit):
        async with self.lock:
            now = time.monotonic()
            retry = 0
            limits = {("account", identifier): identifier_limit, ("ip", ip): ip_limit}
            for key, limit in limits.items():
                recent = [t for t in self.failures.get(key, ()) if now - t < window_seconds]
                self.failures[key] = recent
                if len(recent) >= limit:
                    retry = max(retry, math.ceil(recent[0] + window_seconds - now))
            attempt = Attempt(retry)
            try:
                yield attempt
            finally:
                if attempt.failed:
                    for key in limits:
                        self.failures[key].append(time.monotonic())


@asynccontextmanager
async def database(url):
    engine = create_async_engine(url, hide_parameters=True)
    try:
        async with engine.begin() as connection:
            await connection.run_sync(metadata.create_all)
            await connection.run_sync(schema.create_all)
        yield engine
    finally:
        await engine.dispose()


async def lookup(connection, user: User, request_id: int):
    member = await connection.execute(select(members).where(members.c.user_id == user.id))
    item = await connection.execute(select(requests).where(requests.c.id == request_id))
    actor, resource = member.one_or_none(), item.one_or_none()
    if actor is None or resource is None:
        raise HTTPException(403)
    return actor, resource


def notification(resource, rich):
    body = f"승인 완료 · {resource.title}"
    return Email(
        "admin@example.invalid",
        ("owner@example.invalid", "audit@example.invalid"),
        "요청 처리 결과",
        body,
        f"<p>{escape(body)}</p>" if rich else None,
    )


def application(
    engine, origin: str, sender: Sender, *, rich=False, extra_policies=(), session_lock=None
):
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    sessions = asyncio.Lock() if session_lock is None else session_lock
    submissions = threading.Lock()

    async def ordered_session():
        async with sessions:
            yield

    def submit(message):
        # A cancelled HTTP waiter cannot release the running thread's slot.
        with submissions:
            return sender.send(message)

    auth = create_auth(async_sessionmaker(engine), origin=origin, limiter=LoginLimiter())
    app.include_router(auth.router, dependencies=[Depends(ordered_session, scope="function")])
    gate = Authorizer(
        grants={"manager": ["approve"]},
        roles=lambda actor: [actor.role],
        policies={
            "approve": [
                lambda actor, op, item, ctx: actor.user_id == item.owner,
                lambda actor, op, item, ctx: actor.org == item.org,
                *extra_policies,
            ]
        },
    )

    async def commit_approval(user, request_id):
        try:
            async with engine.begin() as connection:
                # Reserve the SQLite writer before reading membership and ownership.
                await connection.exec_driver_sql("BEGIN IMMEDIATE")
                actor, item = await lookup(connection, user, request_id)
                if not gate.check(actor, "approve", item, None).allowed:
                    raise HTTPException(403)
                message = notification(item, rich)
                changed = await connection.execute(
                    update(requests)
                    .where(requests.c.id == item.id, requests.c.approved_by.is_(None))
                    .values(approved_by=user.id)
                )
                if changed.rowcount != 1:
                    raise HTTPException(409)
        except SQLAlchemyError:
            raise HTTPException(503) from None

        return message

    @app.post("/requests/{request_id}/approve")
    async def approve(request: Request, request_id: Annotated[int, Path(gt=0, le=2**63 - 1)]):
        async with sessions:
            user = await auth.current_user(request)
            message = await commit_approval(user, request_id)

        # The approval is committed. Never retry even if the receipt is lost.
        try:
            result = await asyncio.to_thread(submit, message)
        except Exception:
            raise HTTPException(502, "approval committed, receipt unavailable") from None
        return JSONResponse(asdict(result), headers={"Cache-Control": "no-store"})

    return app
