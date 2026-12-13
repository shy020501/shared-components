"""SQLAlchemy adapters for FastAPI Users. One store per transaction."""

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from hashlib import sha256
from typing import Any

from fastapi import HTTPException, Request
from fastapi_csrf_protect import CsrfProtect
from fastapi_csrf_protect.exceptions import CsrfProtectError
from fastapi_users import BaseUserManager, IntegerIDMixin
from fastapi_users.authentication.strategy.db import DatabaseStrategy
from fastapi_users.db import BaseUserDatabase
from fastapi_users.password import PasswordHelper
from pwdlib import PasswordHash
from pwdlib.hashers.argon2 import Argon2Hasher
from sqlalchemy import DateTime, String, case, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

COOKIE = "__Host-session"
passwords = PasswordHelper(PasswordHash((Argon2Hasher(parallelism=2),)))


def now() -> datetime:
    # Both SQLite and PostgreSQL store these instants as naive UTC.
    return datetime.now(timezone.utc).replace(tzinfo=None)


def error(status: int, retry: int = 0) -> HTTPException:
    headers = {"Cache-Control": "no-store"}
    if retry:
        headers["Retry-After"] = str(retry)
    return HTTPException(status, headers=headers)


class Base(DeclarativeBase):
    pass


class Account(Base):
    __tablename__ = "auth_accounts"

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(254), unique=True)
    hashed_password: Mapped[str] = mapped_column(String(512))
    # Explicit credential changes invalidate in-flight logins. Cost upgrades do not.
    credential_version: Mapped[int] = mapped_column(default=0, server_default="0")
    is_active: Mapped[bool] = mapped_column(default=True)
    is_superuser = False
    is_verified = False


class _Users(BaseUserDatabase[Account, int]):
    def __init__(self, db: AsyncSession):
        self.db = db

    async def get(self, id: int) -> Account | None:
        if id == 0:  # Reserved for the pre-authentication principal. Never persisted.
            return anonymous()
        return await self.db.scalar(select(Account).filter_by(id=id, is_active=True))


def anonymous() -> Account:
    return Account(id=0, email="", hashed_password="", is_active=False)


class _Manager(IntegerIDMixin, BaseUserManager[Account, int]):
    pass


class _CSRF(CsrfProtect):
    # Keep the header contract independent of load_config calls in the host.
    _header_name = "X-CSRF-Token"
    _header_type = None
    _token_location = "header"


class Session(Base):
    __tablename__ = "auth_sessions"

    digest: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[int] = mapped_column(index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime)
    last_seen: Mapped[datetime] = mapped_column(DateTime)
    revoked: Mapped[bool] = mapped_column(default=False)
    csrf_key: Mapped[str] = mapped_column(String(128))
    csrf_token: Mapped[str] = mapped_column(String(128))
    signed_token: Mapped[str] = mapped_column(String(512))

    async def check(self, supplied: str, lifetime: int) -> None:
        # Adapt the library's signed-cookie input from server state only.
        headers = [
            (b"cookie", b"csrf=" + self.signed_token.encode("ascii")),
            (b"x-csrf-token", supplied.encode("latin1")),
        ]
        try:
            await _CSRF().validate_csrf(
                Request({"type": "http", "headers": headers}),
                cookie_key="csrf",
                secret_key=self.csrf_key,
                time_limit=lifetime,
            )
        except CsrfProtectError:
            raise error(403) from None


@dataclass(repr=False)
class _Token:
    token: str
    user_id: int
    created_at: datetime


class Store:
    def __init__(self, db: AsyncSession, lifetime: int, idle: int):
        self.db = db
        self.lifetime = lifetime
        self.idle = idle
        self.strategy: DatabaseStrategy[Account, int, _Token] = DatabaseStrategy(self)
        self.manager = _Manager(_Users(db), passwords)
        self.row: Session | None = None

    def valid(self, instant: datetime):
        return (
            ~Session.revoked,
            Session.created_at > instant - timedelta(seconds=self.lifetime),
            Session.last_seen > instant - timedelta(seconds=self.idle),
        )

    async def get_by_token(self, token: str, max_age: datetime | None = None) -> _Token | None:
        digest = sha256(token.encode()).hexdigest()
        stmt = select(Session).where(Session.digest == digest, *self.valid(now()))
        if max_age is not None:
            stmt = stmt.where(
                Session.created_at > max_age.astimezone(timezone.utc).replace(tzinfo=None)
            )
        self.row = await self.db.scalar(stmt)
        if self.row is None:
            return None
        return _Token(token, self.row.user_id, self.row.created_at)

    async def create(self, create_dict: dict[str, Any]) -> _Token:
        token = _Token(**create_dict, created_at=now())
        key = passwords.generate()
        csrf, signed = _CSRF().generate_csrf_tokens(key)
        self.row = Session(
            digest=sha256(token.token.encode()).hexdigest(),
            user_id=token.user_id,
            created_at=token.created_at,
            last_seen=token.created_at,
            csrf_key=key,
            csrf_token=csrf,
            signed_token=signed,
        )
        self.db.add(self.row)
        await self.db.flush()
        return token

    async def update(self, access_token: _Token, update_dict: dict[str, Any]) -> _Token:
        raise NotImplementedError("Session identifiers are immutable")

    async def delete(self, access_token: _Token) -> None:
        digest = sha256(access_token.token.encode()).hexdigest()
        # Only one simultaneous login/logout may consume this cookie.
        result = await self.db.execute(
            update(Session).where(Session.digest == digest, *self.valid(now())).values(revoked=True)
        )
        if result.rowcount != 1:
            raise error(403)

    async def consume(self, token: str, user: Account) -> None:
        await self.strategy.destroy_token(token, user)
        if self.row is None:  # expired or revoked while checking the password
            raise error(403)

    async def touch(self, row: Session) -> None:
        instant = now()
        result = await self.db.execute(
            update(Session)
            .where(Session.digest == row.digest, *self.valid(instant))
            .values(last_seen=case((Session.last_seen > instant, Session.last_seen), else_=instant))
        )
        if result.rowcount != 1:
            raise error(401)
