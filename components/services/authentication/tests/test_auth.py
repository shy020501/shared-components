import asyncio
import secrets
from contextlib import asynccontextmanager
from datetime import datetime, timedelta

import httpx
import pytest
import pytest_asyncio
from argon2 import PasswordHasher
from fastapi import Depends, FastAPI, HTTPException
from shared_authentication import User, create_auth, metadata
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from .support import Window

ORIGIN = "https://app.example"
COOKIE = "__Host-session"
ACCOUNTS = metadata.tables["auth_accounts"]
SESSIONS = metadata.tables["auth_sessions"]
pytestmark = pytest.mark.asyncio


@pytest_asyncio.fixture
async def host(tmp_path):
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'db'}", hide_parameters=True)
    sessions = async_sessionmaker(engine)
    limiter = Window()
    auth = create_auth(sessions, origin=ORIGIN, limiter=limiter)
    app = FastAPI()
    app.include_router(auth.router)

    @app.post("/write", dependencies=[Depends(auth.csrf)])
    async def write(user: User = Depends(auth.current_user)):  # noqa: B008
        return user

    try:
        async with engine.begin() as conn:
            await conn.run_sync(metadata.create_all)
        yield app, auth, sessions, limiter
    finally:
        await engine.dispose()


def client(app, ip="127.0.0.1"):
    transport = httpx.ASGITransport(app=app, client=(ip, 0))
    return httpx.AsyncClient(transport=transport, base_url=ORIGIN)


@pytest_asyncio.fixture
async def browser(host):
    async with client(host[0]) as http:
        yield http


@pytest.fixture
def data():
    return {"email": "Login@Example.org", "password": secrets.token_urlsafe()}


async def csrf(http):
    response = await http.get("/auth/csrf")
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    return {"Origin": ORIGIN, "X-CSRF-Token": response.json()["csrf_token"]}


async def login(http, data, register=True):
    headers = await csrf(http)
    if register:
        assert (await http.post("/auth/register", headers=headers, json=data)).status_code == 202
    result = await http.post("/auth/login", headers=headers, json=data)
    assert result.status_code == 200
    assert result.json() == {"id": 1, "email": "login@example.org"}
    return await csrf(http)


@pytest.mark.parametrize(
    "origin",
    [
        "http://host",
        "https://x/",
        "https://x?a",
        "https://u@host",
        "https://x#f",
        "null",
        "https://x:443",
        "https://x:99999",
    ],
)
async def test_configuration(origin):
    with pytest.raises(ValueError):
        create_auth(async_sessionmaker(), origin=origin, limiter=Window())


async def test_bad_inputs():
    for arg in [{"lifetime_seconds": 0}, {"idle_seconds": -1}, {"idle_seconds": True}]:
        with pytest.raises(ValueError):
            create_auth(async_sessionmaker(), origin=ORIGIN, limiter=Window(), **arg)
    with pytest.raises(TypeError):
        create_auth(async_sessionmaker(), origin=ORIGIN, limiter=None)


async def test_registration_and_rehash(host, browser, data, caplog):
    sessions = host[2]
    headers = await csrf(browser)
    first = await browser.post("/auth/register", headers=headers, json=data)
    duplicate = await browser.post(
        "/auth/register",
        headers=headers,
        json={"email": " login@example.org ", "password": secrets.token_urlsafe()},
    )
    assert first.status_code == duplicate.status_code == 202
    assert first.json() == duplicate.json() == {"accepted": True}
    assert (await browser.get("/auth/me")).status_code == 401
    async with sessions.begin() as db:
        hashed = (await db.scalars(select(ACCOUNTS.c.hashed_password))).one()
        assert hashed.startswith("$argon2id$v=19$m=65536,t=3,p=2$")
        assert PasswordHasher().verify(hashed, data["password"])
        legacy = PasswordHasher(time_cost=2, parallelism=2).hash(data["password"])
        await db.execute(update(ACCOUNTS).values(hashed_password=legacy))
    responses = [first, duplicate]
    for field in ["role", "is_active", "is_superuser", "permissions"]:
        for route in ["register", "login"]:
            rejected = await browser.post(
                f"/auth/{route}", headers=headers, json={**data, field: True}
            )
            assert rejected.status_code == 422
            responses.append(rejected)
    malformed = await browser.post(
        "/auth/login",
        headers={**headers, "Content-Type": "application/json"},
        content=data["password"] + "{",
    )
    assert malformed.status_code == 422
    responses.append(malformed)
    assert (await browser.post("/auth/login", headers=headers, content="{}")).status_code == 415
    for override in [
        {"email": "bad"},
        {"password": "x"},
        {"password": "x" * 1025},
        {"password": 0},
    ]:
        assert (
            await browser.post("/auth/login", headers=headers, json={**data, **override})
        ).status_code == 422
    failed = await browser.post(
        "/auth/login", headers=headers, json={**data, "password": secrets.token_urlsafe()}
    )
    unknown = await browser.post(
        "/auth/login", headers=headers, json={**data, "email": "new@example.org"}
    )
    assert failed.status_code == unknown.status_code == 401
    assert failed.content == unknown.content
    responses.extend([failed, unknown])
    old = browser.cookies[COOKIE]
    await login(browser, data, False)
    async with sessions() as db:
        upgraded = await db.scalar(select(ACCOUNTS.c.hashed_password))
        assert upgraded.startswith("$argon2id$v=19$m=65536,t=3,p=2$")
        assert PasswordHasher().verify(upgraded, data["password"])
        rows = (await db.execute(select(SESSIONS))).all()
        assert all(old not in str(r) and browser.cookies[COOKIE] not in str(r) for r in rows)
    observed = caplog.text + "".join(r.text + str(r.headers) for r in responses)
    assert not any(
        secret in observed
        for secret in (
            old,
            browser.cookies[COOKIE],
            headers["X-CSRF-Token"],
            data["password"],
            hashed,
            legacy,
            upgraded,
        )
    )


@pytest.mark.parametrize("path", ["/auth/register", "/auth/login", "/auth/logout", "/write"])
async def test_csrf_enforced(host, browser, data, path):
    headers = await login(browser, data)
    async with client(host[0]) as other:
        foreign = await csrf(other)
        for invalid in [
            {},
            {"Origin": ORIGIN},
            {"X-CSRF-Token": headers["X-CSRF-Token"]},
            {**headers, "Origin": ORIGIN + ".evil"},
            foreign,
            [*headers.items(), ("Origin", ORIGIN)],
            [*headers.items(), ("X-CSRF-Token", "extra")],
        ]:
            response = await browser.post(path, headers=invalid, json=data)
            assert response.status_code == 403
        assert (await browser.post("/write", headers=headers)).status_code == 200


async def test_rotation_and_replay(host, browser, data):
    pre = await csrf(browser)
    first = browser.cookies[COOKIE]
    current = await login(browser, data)
    second = browser.cookies[COOKIE]
    assert first != second and current != pre
    fresh = await login(browser, data, False)
    third = browser.cookies[COOKIE]
    assert second != third and fresh != current
    for invalid in [pre, current]:
        assert (await browser.post("/auth/logout", headers=invalid)).status_code == 403
    assert (await browser.get("/auth/me")).status_code == 200
    out = await browser.post("/auth/logout", headers=fresh)
    assert out.status_code == 204 and not out.content
    assert COOKIE not in browser.cookies
    for token, headers in [(first, pre), (second, current), (third, fresh)]:
        async with client(host[0]) as other:
            other.cookies.set(COOKIE, token)
            assert (await other.get("/auth/me")).status_code == 401
            assert (await other.post("/auth/login", headers=headers, json=data)).status_code == 403


async def test_concurrent_sessions(host, browser, data):
    app, auth, _, _ = host
    async with client(app) as other:
        await login(browser, data)
        headers = await login(other, data, False)
        assert (await other.post("/auth/logout", headers=headers)).status_code == 204
        assert (await browser.get("/auth/me")).status_code == 200
        await login(other, data, False)
        new = {**data, "password": secrets.token_urlsafe()}
        await auth.change_password(1, new["password"])
        for http in (browser, other):
            assert (await http.get("/auth/me")).status_code == 401
        rejected = await browser.post("/auth/login", headers=await csrf(browser), json=data)
        assert rejected.status_code == 401
        for http in (browser, other):
            await login(http, new, False)
        await auth.deactivate(1)
        for http in (browser, other):
            assert (await http.get("/auth/me")).status_code == 401
        denied = await browser.post("/auth/login", headers=await csrf(browser), json=new)
        assert denied.status_code == 401 and denied.content == rejected.content
        with pytest.raises(LookupError):
            await auth.deactivate(10)
        with pytest.raises(ValueError):
            await auth.change_password(1, "x")


async def test_racing_rotation(host, browser, data):
    headers = await csrf(browser)
    await browser.post("/auth/register", headers=headers, json=data)
    async with client(host[0]) as other:
        other.cookies.set(COOKIE, browser.cookies[COOKIE])
        results = await asyncio.gather(
            *(c.post("/auth/login", headers=headers, json=data) for c in (browser, other))
        )
        assert sorted(r.status_code for r in results) == [200, 403]


@pytest.mark.parametrize("custom", [False, True])
async def test_deadlines(host, data, monkeypatch, custom):
    app, _, sessions, limiter = host
    idle, lifetime = 1800, 28800
    if custom:
        idle, lifetime = 3, 8
        app = FastAPI()
        app.include_router(
            create_auth(
                sessions,
                origin=ORIGIN,
                limiter=limiter,
                lifetime_seconds=lifetime,
                idle_seconds=idle,
            ).router
        )
    start = datetime(2026, 1, 1)
    instant = start
    monkeypatch.setattr("shared_authentication._store.now", lambda: instant)
    async with client(app) as http:
        await login(http, data)
        instant = start + timedelta(seconds=idle - 1)
        await csrf(http)
        assert (await http.post("/auth/logout")).status_code == 403
        denied = await http.post(
            "/auth/login",
            headers=await csrf(http),
            json={**data, "password": secrets.token_urlsafe()},
        )
        assert denied.status_code == 401
        instant = start + timedelta(seconds=idle)
        assert (await http.get("/auth/me")).status_code == 401
        await login(http, data, False)
        start = instant
        for seconds in [*range(idle - 1, lifetime, idle - 1), lifetime - 1]:
            instant = start + timedelta(seconds=seconds)
            assert (await http.get("/auth/me")).status_code == 200
        instant = start + timedelta(seconds=lifetime)
        assert (await http.get("/auth/me")).status_code == 401


async def test_identifier_limit(host, browser, data):
    limiter = host[3]
    headers = await csrf(browser)
    for _ in range(5):
        assert (await browser.post("/auth/login", headers=headers, json=data)).status_code == 401
    async with client(host[0], "192.0.2.1") as other:
        blocked = await other.post(
            "/auth/login", headers=await csrf(other), json={**data, "email": "login@example.org"}
        )
        assert blocked.status_code == 429 and blocked.headers["retry-after"] == "600"
    limiter.now = 599.1
    blocked = await browser.post("/auth/login", headers=headers, json=data)
    assert blocked.status_code == 429 and blocked.headers["retry-after"] == "1"
    limiter.now = 600
    assert (await browser.post("/auth/login", headers=headers, json=data)).status_code == 401


async def test_ip_limit(host, browser, data):
    headers = await csrf(browser)
    for i in range(30):
        rejected = await browser.post(
            "/auth/login",
            headers={**headers, "X-Forwarded-For": f"192.0.2.{i}"},
            json={**data, "email": f"user{i}@example.org"},
        )
        assert rejected.status_code == 401
    blocked = await browser.post("/auth/login", headers=headers, json=data)
    assert blocked.status_code == 429 and blocked.headers["retry-after"] == "600"
    host[3].now = 600
    assert (await browser.post("/auth/login", headers=headers, json=data)).status_code == 401


@pytest.mark.parametrize("phase", ["read", "write"])
async def test_fail_closed(host, browser, data, phase):
    headers = await csrf(browser)
    await browser.post("/auth/register", headers=headers, json=data)
    host[3].outage = phase
    result = await browser.post("/auth/login", headers=headers, json=data)
    assert result.status_code == 503 and "set-cookie" not in result.headers
    assert (await browser.get("/auth/me")).status_code == 401


async def test_database_failure(host, browser):
    async with host[2].begin() as db:
        await db.run_sync(lambda s: metadata.drop_all(s.connection()))
    assert (await browser.get("/auth/csrf")).status_code == 503
    with pytest.raises(HTTPException) as failure:
        await host[1].deactivate(1)
    assert failure.value.status_code == 503


async def test_verified_account_limit_and_release(host, browser, data):
    headers = await csrf(browser)
    await browser.post("/auth/register", headers=headers, json=data)
    bad = {**data, "password": secrets.token_urlsafe()}
    for _ in range(5):
        assert (await browser.post("/auth/login", headers=headers, json=bad)).status_code == 401
    blocked = await browser.post("/auth/login", headers=headers, json=data)
    assert blocked.status_code == 429 and "set-cookie" not in blocked.headers
    host[3].now = 600
    await login(browser, data, False)


async def test_cookie_scope_and_tampered_signature(host, browser, data):
    response = await browser.get("/auth/csrf")
    attrs = {item.strip().lower() for item in response.headers["set-cookie"].split(";")[1:]}
    assert attrs == {"path=/", "secure", "httponly", "samesite=strict"}
    headers = await csrf(browser)
    async with host[2].begin() as db:
        await db.execute(update(SESSIONS).values(signed_token="invalid"))
    assert (await browser.post("/auth/login", headers=headers, json=data)).status_code == 403


async def test_invalid_client_address(host, data):
    async with client(host[0], "proxy.invalid") as http:
        headers = await csrf(http)
        result = await http.post("/auth/login", headers=headers, json=data)
        assert result.status_code == 503
        assert not host[3].history


async def test_password_change_during_login(host, browser, data):
    _, auth, sessions, limiter = host
    headers = await csrf(browser)
    await browser.post("/auth/register", headers=headers, json=data)

    class ChangeOnExit:
        @asynccontextmanager
        async def attempt(self, *args, **kwargs):
            async with limiter.attempt(*args, **kwargs) as attempt:
                yield attempt
            await auth.change_password(1, secrets.token_urlsafe())

    racing = create_auth(sessions, origin=ORIGIN, limiter=ChangeOnExit())
    app = FastAPI()
    app.include_router(racing.router)
    async with client(app) as other:
        other.cookies.set(COOKIE, browser.cookies[COOKIE])
        failed = await other.post("/auth/login", headers=headers, json=data)
        assert failed.status_code == 401 and "set-cookie" not in failed.headers
