"""Same-origin browser authentication for FastAPI."""

import asyncio
import re
from collections.abc import Callable
from contextlib import AbstractAsyncContextManager, asynccontextmanager
from dataclasses import dataclass
from ipaddress import ip_address
from string import ascii_lowercase, ascii_uppercase
from typing import Protocol, TypeVar
from unicodedata import normalize
from urllib.parse import urlsplit

from email_validator import EmailNotValidError, validate_email
from fastapi import APIRouter, Request, Response
from fastapi.responses import JSONResponse
from fastapi_users.authentication import CookieTransport
from pydantic import BaseModel, ConfigDict, SecretStr, ValidationError
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from ._store import COOKIE, Account, Base, Session, Store, anonymous, error, passwords

__all__ = ["Attempt", "Auth", "Limiter", "User", "create_auth", "metadata"]

metadata = Base.metadata
_Result = TypeVar("_Result")
_ASCII_LOWER = str.maketrans(ascii_uppercase, ascii_lowercase)


@dataclass(frozen=True)
class User:
    id: int
    email: str


@dataclass
class Attempt:
    retry_after: int = 0
    failed: bool = False


class Limiter(Protocol):
    def attempt(
        self,
        identifier: str,
        ip: str,
        *,
        window_seconds: int,
        identifier_limit: int,
        ip_limit: int,
    ) -> AbstractAsyncContextManager[Attempt]:
        """Reserve both keys atomically and persist failed attempts on exit."""
        ...


class _Credentials(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, hide_input_in_errors=True)
    email: str
    password: SecretStr


def _password(value: str) -> str:
    if not isinstance(value, str) or not 8 <= len(value) <= 1024:
        raise ValueError("invalid password length")
    return value


async def _credentials(request: Request) -> tuple[str, str]:
    if request.headers.get("content-type", "").split(";")[0].strip().lower() != "application/json":
        raise error(415)
    try:
        data = _Credentials.model_validate_json(await request.body())
        address = validate_email(data.email.strip(), check_deliverability=False)
        # Keep the library's IDNA identity. Unicode casefold would merge distinct domains.
        # Lowercasing can introduce a new composition (e.g. j + combining caron).
        local = normalize("NFC", address.local_part.translate(_ASCII_LOWER))
        email = f"{local}@{address.ascii_domain}"
        if len(email) > 254:
            raise ValueError
        return email, _password(data.password.get_secret_value())
    except (ValidationError, EmailNotValidError, ValueError):
        raise error(422) from None


def _check_origin(origin: str) -> None:
    if not isinstance(origin, str) or not origin.isascii() or not origin.startswith("https://"):
        raise ValueError("expected an HTTPS origin")
    parts = urlsplit(origin)
    host = parts.hostname or ""
    if ":" in host:
        host = f"[{ip_address(host)}]"
    elif not all(re.fullmatch(r"(?!-)[a-z0-9-]{1,63}(?<!-)", label) for label in host.split(".")):
        raise ValueError("invalid origin host")
    port = "" if parts.port is None else f":{parts.port}"
    if parts.port in (0, 443) or origin != f"https://{host}{port}":
        raise ValueError("expected a canonical HTTPS origin")


def _json(data: dict, status: int = 200) -> JSONResponse:
    return JSONResponse(data, status_code=status, headers={"Cache-Control": "no-store"})


class Auth:
    def __init__(
        self,
        sessions: async_sessionmaker[AsyncSession],
        origin: str,
        limiter: Limiter,
        lifetime_seconds: int,
        idle_seconds: int,
        *,
        window_seconds: int = 600,
        identifier_limit: int = 5,
        ip_limit: int = 30,
    ):
        _check_origin(origin)
        for duration in (lifetime_seconds, idle_seconds):
            if type(duration) is not int or not 0 < duration <= 2**31 - 1:
                raise ValueError("invalid session duration")
        for value in (window_seconds, identifier_limit, ip_limit):
            if type(value) is not int or not 0 < value <= 2**31 - 1:
                raise ValueError("invalid login limit")
        if not callable(getattr(limiter, "attempt", None)):
            raise TypeError("expected a login limiter")
        self._sessions = sessions
        self._origin = origin
        self._limiter = limiter
        self._window_seconds = window_seconds
        self._identifier_limit = identifier_limit
        self._ip_limit = ip_limit
        self._lifetime = lifetime_seconds
        self._idle = idle_seconds
        self._cookies = CookieTransport(cookie_name=COOKIE, cookie_samesite="strict")
        self._workers = asyncio.Semaphore(2)
        self.router = APIRouter(prefix="/auth")
        self.router.get("/csrf")(self._csrf)
        self.router.post("/register", status_code=202)(self._register)
        self.router.post("/login")(self._login)
        self.router.get("/me")(self._me)
        self.router.post("/logout", status_code=204)(self._logout)

    @asynccontextmanager
    async def _store(self):
        try:
            async with self._sessions.begin() as db:
                yield Store(db, self._lifetime, self._idle)
        except SQLAlchemyError:
            raise error(503) from None

    async def _issue(self, store: Store, account: Account) -> str:
        token = await store.strategy.write_token(account)
        cookie = await self._cookies.get_login_response(token)
        return cookie.headers["set-cookie"]

    async def _csrf(self, request: Request) -> Response:
        # Cross-site navigations can omit an existing Strict cookie but still store a new one.
        sites = request.headers.getlist("sec-fetch-site")
        origins = request.headers.getlist("origin")
        if (
            not (sites or origins)
            or (sites and sites != ["same-origin"])
            or (origins and origins != [self._origin])
        ):
            raise error(403)
        async with self._store() as store:
            user = await store.strategy.read_token(request.cookies.get(COOKIE), store.manager)
            cookie = await self._issue(store, anonymous()) if user is None else None
            assert store.row is not None
            response = _json({"csrf_token": store.row.csrf_token})
            if cookie:
                response.headers["set-cookie"] = cookie
            return response

    async def _verified(self, request: Request, store: Store) -> Account:
        headers = request.headers.getlist("x-csrf-token")
        if (
            request.headers.getlist("origin") != [self._origin]
            or len(headers) != 1
            or not headers[0]
            or headers[0].strip() != headers[0]
        ):
            raise error(403)
        user = await store.strategy.read_token(request.cookies.get(COOKIE), store.manager)
        if user is None or store.row is None:
            raise error(403)
        await store.row.check(headers[0], self._lifetime)
        return user

    async def csrf(self, request: Request) -> None:
        """FastAPI dependency. Accepts both pre-login and authenticated sessions."""
        async with self._store() as store:
            await self._verified(request, store)

    async def current_user(self, request: Request) -> User:
        async with self._store() as store:
            if request.method in {"GET", "HEAD", "OPTIONS"}:
                account = await store.strategy.read_token(
                    request.cookies.get(COOKIE), store.manager
                )
            else:
                account = await self._verified(request, store)
            if not account or not account.is_active or store.row is None:
                raise error(401)
            await store.touch(store.row)
            return User(account.id, account.email)

    async def _me(self, request: Request) -> Response:
        user = await self.current_user(request)
        return _json({"id": user.id, "email": user.email})

    async def _password_job(self, operation: Callable[..., _Result], *args: str) -> _Result:
        # Cancellation of the waiter cannot stop an already-running Argon2 worker.
        # The executor future owns the permit until the thread has actually returned.
        def finished(future: asyncio.Future[_Result]) -> None:
            self._workers.release()
            if not future.cancelled():
                future.exception()  # also observe failures when the waiter is gone

        await self._workers.acquire()
        try:
            job = asyncio.get_running_loop().run_in_executor(None, operation, *args)
        except BaseException:
            self._workers.release()
            raise
        job.add_done_callback(finished)
        return await asyncio.shield(job)

    async def _hash(self, password: str) -> str:
        return await self._password_job(passwords.hash, password)

    async def _register(self, request: Request) -> Response:
        await self.csrf(request)
        email, password = await _credentials(request)
        hashed = await self._hash(password)
        async with self._store() as store:
            await self._verified(request, store)
            store.db.add(Account(email=email, hashed_password=hashed))
            try:
                # A first SAVEPOINT can commit independently in SQLite legacy mode.
                await store.db.flush()
            except IntegrityError:
                await store.db.rollback()
                async with self._store() as check:
                    if await check.db.scalar(select(Account.id).filter_by(email=email)) is None:
                        raise error(503) from None
        return _json({"accepted": True}, 202)

    async def _authenticate(
        self, email: str, password: str, ip: str
    ) -> tuple[int, int, str | None]:
        verified = None
        complete = False
        try:
            async with self._limiter.attempt(
                email,
                ip,
                window_seconds=self._window_seconds,
                identifier_limit=self._identifier_limit,
                ip_limit=self._ip_limit,
            ) as attempt:
                if type(attempt.retry_after) is not int or attempt.retry_after < 0:
                    raise ValueError
                retry = attempt.retry_after
                if not retry:
                    async with self._sessions() as db:
                        account = await db.scalar(select(Account).filter_by(email=email))
                    if account is None:
                        await self._hash(password)
                    else:
                        valid, replacement = await self._password_job(
                            passwords.verify_and_update, password, account.hashed_password
                        )
                        if valid and account.is_active:
                            verified = account.id, account.credential_version, replacement
                    attempt.failed = verified is None
                complete = True
        except Exception:
            # Includes reservation and persistence failures. No session issued yet.
            raise error(503) from None
        if not complete:
            raise error(503)
        if retry:
            raise error(429, retry)
        if verified is None:
            raise error(401)
        return verified

    async def _login(self, request: Request) -> Response:
        await self.csrf(request)
        email, password = await _credentials(request)
        if not request.client:
            raise error(503)
        try:
            ip = ip_address(request.client.host)
        except ValueError:
            raise error(503) from None
        client = str(getattr(ip, "ipv4_mapped", None) or ip)
        uid, version, replacement = await self._authenticate(email, password, client)
        async with self._store() as store:
            # Serialize against password changes and deactivation, including on SQLite.
            result = await store.db.execute(
                update(Account)
                .where(Account.id == uid, Account.is_active, Account.credential_version == version)
                .values(hashed_password=replacement or Account.hashed_password)
            )
            if result.rowcount != 1:
                raise error(401)
            old = await self._verified(request, store)
            await store.consume(request.cookies[COOKIE], old)
            account = await store.db.get(Account, uid)
            assert account is not None
            response = _json({"id": uid, "email": account.email})
            response.headers["set-cookie"] = await self._issue(store, account)
            return response

    async def _logout(self, request: Request) -> Response:
        async with self._store() as store:
            account = await self._verified(request, store)
            await store.consume(request.cookies[COOKIE], account)
            response = await self._cookies.get_logout_response()
            response.headers["Cache-Control"] = "no-store"
            return response

    async def _invalidate(self, user_id: int, **changes) -> None:
        async with self._store() as store:
            result = await store.db.execute(
                update(Account)
                .filter_by(id=user_id)
                .values(credential_version=Account.credential_version + 1, **changes)
            )
            if result.rowcount != 1:
                raise LookupError("unknown user")
            await store.db.execute(update(Session).filter_by(user_id=user_id).values(revoked=True))

    async def change_password(self, user_id: int, password: str) -> None:
        await self._invalidate(user_id, hashed_password=await self._hash(_password(password)))

    async def deactivate(self, user_id: int) -> None:
        await self._invalidate(user_id, is_active=False)


def create_auth(
    sessions: async_sessionmaker[AsyncSession],
    *,
    origin: str,
    limiter: Limiter,
    lifetime_seconds: int = 28800,
    idle_seconds: int = 1800,
    window_seconds: int = 600,
    identifier_limit: int = 5,
    ip_limit: int = 30,
) -> Auth:
    return Auth(
        sessions,
        origin,
        limiter,
        lifetime_seconds,
        idle_seconds,
        window_seconds=window_seconds,
        identifier_limit=identifier_limit,
        ip_limit=ip_limit,
    )
