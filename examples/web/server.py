"""A single-worker, same-origin reading list."""

import asyncio
import math
import time
from contextlib import asynccontextmanager
from enum import Enum
from pathlib import Path

from asyncpg import PostgresError
from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field
from shared_authentication import Attempt, User, create_auth, metadata
from shared_database import Database
from sqlalchemy import (
    URL,
    Column,
    Float,
    Integer,
    MetaData,
    String,
    Table,
    UniqueConstraint,
    delete,
    event,
    select,
    text,
)
from sqlalchemy.dialects import postgresql, sqlite
from sqlalchemy.exc import OperationalError, SQLAlchemyError

schema = MetaData()
books = Table(
    "books",
    schema,
    Column("id", Integer, primary_key=True),
    Column("owner", Integer, nullable=False),
    Column("title", String(100), nullable=False),
    UniqueConstraint("owner", "title"),
)
failures = Table(
    "login_failures",
    schema,
    Column("identifier", String(254), nullable=False),
    Column("ip", String(45), nullable=False),
    Column("at", Float, nullable=False),
)


async def migrate(db: Database, target=2):
    """Run once before accepting traffic. Both revisions support the same app."""
    async with db.engine.begin() as conn:
        await conn.execute(text("CREATE TABLE IF NOT EXISTS revisions (v INTEGER PRIMARY KEY)"))
        version = await conn.scalar(text("SELECT COALESCE(max(v), 0) FROM revisions"))
        if target not in (1, 2) or version > target:
            raise ValueError("Unsupported schema")
        if version < 1:
            await conn.run_sync(metadata.create_all)
            await conn.run_sync(schema.create_all)
            await conn.execute(text("INSERT INTO revisions VALUES (1)"))
        if version < 2 and target == 2:
            await conn.execute(text("INSERT INTO revisions VALUES (2)"))
            await conn.execute(text("CREATE INDEX books_by_owner ON books(owner, id)"))
        if conn.dialect.name == "postgresql":
            for grant in (
                "GRANT SELECT ON revisions TO reader",
                "GRANT SELECT, INSERT ON books TO reader",
                "GRANT SELECT, INSERT, UPDATE ON auth_accounts, auth_sessions TO reader",
                "GRANT SELECT, INSERT, DELETE ON login_failures TO reader",
                "GRANT USAGE ON SEQUENCE books_id_seq, auth_accounts_id_seq TO reader",
            ):
                await conn.execute(text(grant))


class Limiter:
    """One event loop serializes reservations. The rolling window survives restarts."""

    def __init__(self, db):
        self.db = db
        self.lock = asyncio.Lock()

    @asynccontextmanager
    async def attempt(self, identifier, ip, *, window_seconds, identifier_limit, ip_limit):
        async with self.lock:
            now = time.time()
            retry = 0
            async with self.db.transaction() as session:
                await session.execute(delete(failures).where(failures.c.at <= now - window_seconds))
                for key, limit in (
                    (failures.c.identifier == identifier, identifier_limit),
                    (failures.c.ip == ip, ip_limit),
                ):
                    cutoff = await session.scalar(
                        select(failures.c.at)
                        .where(key)
                        .order_by(failures.c.at.desc())
                        .offset(limit - 1)
                        .limit(1)
                    )
                    if cutoff is not None:
                        retry = max(retry, math.ceil(cutoff + window_seconds - now))
            attempt = Attempt(retry)
            try:
                yield attempt
            finally:
                if attempt.failed:
                    async with self.db.transaction() as session:
                        await session.execute(
                            failures.insert().values(identifier=identifier, ip=ip, at=time.time())
                        )


MAX_BODY = 32 * 1024


class BodyLimit:
    """Count bytes before JSON parsing, including requests without Content-Length."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)

        body = bytearray()
        while True:
            message = await receive()
            if message["type"] == "http.disconnect":
                return
            chunk = message.get("body", b"")
            if len(body) + len(chunk) > MAX_BODY:
                return await Response(status_code=413)(scope, receive, send)
            body.extend(chunk)
            if not message.get("more_body", False):
                break

        delivered = False

        async def replay():
            nonlocal delivered
            if delivered:
                return await receive()
            delivered = True
            return {"type": "http.request", "body": bytes(body)}

        await self.app(scope, replay, send)


def connect(dialect, record, args, kwargs):
    # asyncpg can raise a socket exception before SQLAlchemy has a connection.
    try:
        return dialect.connect(*args, **kwargs)
    except (OSError, PostgresError) as error:
        raise OperationalError(None, None, error, hide_parameters=True) from None


class NewBook(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, strict=True)
    title: str = Field(min_length=1, max_length=100, pattern=r"^[^\x00]+$")


class Policy(Enum):
    DEFAULT = "default"
    LIMITED = "limited"

    def database(self, url: URL) -> Database:
        if self is Policy.LIMITED:
            return Database(url, pool_size=2, max_overflow=0, pool_timeout=2, pool_pre_ping=True)
        return Database(url)


def application(db: Database, origin: str, assets: Path, *, idle=1800, policy=Policy.DEFAULT):
    limits = (
        dict(window_seconds=900, identifier_limit=3, ip_limit=10)
        if policy is Policy.LIMITED
        else {}
    )
    auth = create_auth(db.sessions, origin=origin, limiter=Limiter(db), idle_seconds=idle, **limits)

    @asynccontextmanager
    async def lifespan(app):
        try:
            yield
        finally:
            await db.close()

    app = FastAPI(openapi_url=None, lifespan=lifespan)
    app.add_middleware(BodyLimit)
    app.include_router(auth.router)
    if db.engine.dialect.name == "postgresql":
        event.listen(db.engine.sync_engine, "do_connect", connect)

    @app.middleware("http")
    async def boundary(request: Request, call_next):
        if request.url.scheme != "https" or request.headers.getlist("host") != [
            origin.removeprefix("https://")
        ]:
            return Response(status_code=400)
        response = await call_next(request)
        response.headers.update(
            {
                "Cache-Control": "no-store",
                "Content-Security-Policy": "default-src 'self'; base-uri 'none'; "
                "frame-ancestors 'none'; form-action 'none'; object-src 'none'; "
                "img-src 'self' data:",
                "Referrer-Policy": "no-referrer",
                "X-Content-Type-Options": "nosniff",
            }
        )
        return response

    @app.exception_handler(RequestValidationError)
    async def invalid(request, error):
        return Response(status_code=422)

    @app.exception_handler(SQLAlchemyError)
    async def unavailable(request, error):
        return Response(status_code=503)

    current = Depends(auth.current_user)

    @app.get("/api/books")
    async def listing(user: User = current):
        async with db.transaction() as session:
            rows = await session.execute(
                select(books.c.id, books.c.title)
                .where(books.c.owner == user.id)
                .order_by(books.c.id.desc())
            )
            return {"email": user.email, "books": rows.mappings().all()}

    @app.post("/api/books", status_code=201, dependencies=[Depends(auth.csrf)])
    async def add(book: NewBook, user: User = current):
        dialect = postgresql if db.engine.dialect.name == "postgresql" else sqlite
        async with db.transaction() as session:
            new_id = await session.scalar(
                dialect.insert(books)
                .values(owner=user.id, title=book.title)
                .on_conflict_do_nothing(index_elements=["owner", "title"])
                .returning(books.c.id)
            )
            if new_id is None:
                raise HTTPException(409)
            return {"id": new_id, "title": book.title}

    app.mount("/", StaticFiles(directory=assets, html=True))
    return app
