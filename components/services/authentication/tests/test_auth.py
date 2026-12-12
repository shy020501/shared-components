import asyncio
import secrets
import threading
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from datetime import datetime, timedelta

import httpx
import pytest
import pytest_asyncio
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from fastapi import Depends, FastAPI, HTTPException
from shared_authentication import Attempt, Auth, User, create_auth, metadata
from sqlalchemy import event, select, update
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.orm import Session

from .support import PrivateFields, Window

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


def verify_password(hashed, password):
    try:
        if PasswordHasher().verify(hashed, password):
            return
    except (InvalidHashError, VerificationError):
        pass
    pytest.fail("password did not verify", pytrace=False)


@pytest.fixture
def data():
    return PrivateFields(email="Login@Example.org", password=secrets.token_urlsafe())


def no_cookie(response):
    if "set-cookie" in response.headers:
        pytest.fail("unexpected session cookie", pytrace=False)


async def csrf(http):
    response = await http.get("/auth/csrf", headers={"Origin": ORIGIN})
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    return PrivateFields({"Origin": ORIGIN, "X-CSRF-Token": response.json()["csrf_token"]})


async def login(http, data, register=True):
    headers = await csrf(http)
    if register:
        assert (await http.post("/auth/register", headers=headers, json=data)).status_code == 202
    result = await http.post("/auth/login", headers=headers, json=data)
    assert result.status_code == 200
    if result.json() != {"id": 1, "email": "login@example.org"}:
        pytest.fail("unexpected public user fields", pytrace=False)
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
    if not first.json() == duplicate.json() == {"accepted": True}:
        pytest.fail("unexpected registration response", pytrace=False)
    assert (await browser.get("/auth/me")).status_code == 401
    async with sessions.begin() as db:
        hashed = (await db.scalars(select(ACCOUNTS.c.hashed_password))).one()
        if not hashed.startswith("$argon2id$v=19$m=65536,t=3,p=2$"):
            pytest.fail("unexpected registration hash parameters", pytrace=False)
        verify_password(hashed, data["password"])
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
    if failed.content != unknown.content:
        pytest.fail("authentication failure responses differ", pytrace=False)
    responses.extend([failed, unknown])
    old = browser.cookies[COOKIE]
    await login(browser, data, False)
    async with sessions() as db:
        upgraded = await db.scalar(select(ACCOUNTS.c.hashed_password))
        if not upgraded.startswith("$argon2id$v=19$m=65536,t=3,p=2$"):
            pytest.fail("unexpected rehash parameters", pytrace=False)
        verify_password(upgraded, data["password"])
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
    if first == second or current == pre:
        pytest.fail("login did not rotate session and CSRF", pytrace=False)
    fresh = await login(browser, data, False)
    third = browser.cookies[COOKIE]
    if second == third or fresh == current:
        pytest.fail("reauthentication did not rotate session and CSRF", pytrace=False)
    for invalid in [pre, current]:
        assert (await browser.post("/auth/logout", headers=invalid)).status_code == 403
    assert (await browser.get("/auth/me")).status_code == 200
    out = await browser.post("/auth/logout", headers=fresh)
    assert out.status_code == 204
    if out.content:
        pytest.fail("unexpected logout body", pytrace=False)
    if COOKIE in browser.cookies:
        pytest.fail("logout did not clear the session cookie", pytrace=False)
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
        new = PrivateFields(data, password=secrets.token_urlsafe())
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
        assert denied.status_code == 401
        if denied.content != rejected.content:
            pytest.fail("disabled account response differs", pytrace=False)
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
    assert result.status_code == 503
    no_cookie(result)
    assert (await browser.get("/auth/me")).status_code == 401


async def test_database_failure(host, browser):
    async with host[2].begin() as db:
        await db.run_sync(lambda s: metadata.drop_all(s.connection()))
    assert (await browser.get("/auth/csrf", headers={"Origin": ORIGIN})).status_code == 503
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
    assert blocked.status_code == 429
    no_cookie(blocked)
    host[3].now = 600
    await login(browser, data, False)


async def test_cookie_scope_and_tampered_signature(host, browser, data):
    response = await browser.get("/auth/csrf", headers={"Origin": ORIGIN})
    attrs = {item.strip().lower() for item in response.headers["set-cookie"].split(";")[1:]}
    if attrs != {"path=/", "secure", "httponly", "samesite=strict"}:
        pytest.fail("unexpected cookie scope", pytrace=False)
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


@pytest.mark.parametrize("change", ["password", "deactivate"])
async def test_password_change_during_login(host, browser, data, change):
    _, auth, sessions, limiter = host
    headers = await csrf(browser)
    await browser.post("/auth/register", headers=headers, json=data)

    await login(browser, data, False)
    async with sessions.begin() as db:
        legacy = PasswordHasher(time_cost=2, parallelism=2).hash(data["password"])
        await db.execute(update(ACCOUNTS).values(hashed_password=legacy))
    new_password = secrets.token_urlsafe()

    class ChangeOnExit:
        @asynccontextmanager
        async def attempt(self, *args, **kwargs):
            async with limiter.attempt(*args, **kwargs) as attempt:
                yield attempt
            if change == "password":
                await auth.change_password(1, new_password)
            else:
                await auth.deactivate(1)

    racing = create_auth(sessions, origin=ORIGIN, limiter=ChangeOnExit())
    app = FastAPI()
    app.include_router(racing.router)
    async with client(app) as other:
        headers = await csrf(other)
        failed = await other.post("/auth/login", headers=headers, json=data)
        assert failed.status_code == 401
        no_cookie(failed)
    assert (await browser.get("/auth/me")).status_code == 401
    headers = await csrf(browser)
    rejected = await browser.post("/auth/login", headers=headers, json=data)
    assert rejected.status_code == 401
    if change == "password":
        await login(browser, PrivateFields(data, password=new_password), False)


async def test_csrf_bootstrap_requires_trusted_origin(host, browser, data):
    await login(browser, data)
    cookie = browser.cookies[COOKIE]
    for headers in [
        {},
        {"Origin": "null"},
        {"Origin": ORIGIN + ".invalid"},
        {"Sec-Fetch-Site": "none"},
        {"Sec-Fetch-Site": "same-site"},
        {"Sec-Fetch-Site": "cross-site", "Origin": ORIGIN},
        {"Sec-Fetch-Site": "same-origin", "Origin": "https://other.example"},
        [("Origin", ORIGIN), ("Origin", ORIGIN)],
        [("Sec-Fetch-Site", "same-origin"), ("Sec-Fetch-Site", "same-origin")],
    ]:
        result = await browser.get("/auth/csrf", headers=headers)
        assert result.status_code == 403
        no_cookie(result)
        async with client(host[0]) as empty:
            result = await empty.get("/auth/csrf", headers=headers)
            assert result.status_code == 403
            no_cookie(result)
    for headers in [
        {"Sec-Fetch-Site": "same-origin"},
        {"Origin": ORIGIN},
        {"Origin": ORIGIN, "Sec-Fetch-Site": "same-origin"},
    ]:
        result = await browser.get("/auth/csrf", headers=headers)
        assert result.status_code == 200
        no_cookie(result)
    if browser.cookies[COOKIE] != cookie:
        pytest.fail("CSRF bootstrap replaced the active session", pytrace=False)
    assert (await browser.get("/auth/me")).status_code == 200


async def test_parallel_password_upgrade(host, browser, data):
    _, _, sessions, limiter = host
    await browser.post("/auth/register", headers=await csrf(browser), json=data)
    async with sessions.begin() as db:
        legacy = PasswordHasher(time_cost=2, parallelism=2).hash(data["password"])
        await db.execute(update(ACCOUNTS).values(hashed_password=legacy))

    class MeetAfterVerification:
        barrier = asyncio.Barrier(2)

        @asynccontextmanager
        async def attempt(self, *args, **kwargs):
            async with limiter.attempt(*args, **kwargs) as attempt:
                yield attempt
            await asyncio.wait_for(self.barrier.wait(), timeout=10)

    app = FastAPI()
    app.include_router(create_auth(sessions, origin=ORIGIN, limiter=MeetAfterVerification()).router)
    async with client(app) as first, client(app) as second:
        headers = [await csrf(http) for http in (first, second)]
        responses = await asyncio.gather(
            *(
                http.post("/auth/login", headers=token, json=data)
                for http, token in zip((first, second), headers, strict=True)
            )
        )
        assert [r.status_code for r in responses] == [200, 200]
        for http in (first, second):
            assert (await http.get("/auth/me")).status_code == 200
    async with sessions() as db:
        upgraded = await db.scalar(select(ACCOUNTS.c.hashed_password))
        verify_password(upgraded, data["password"])
        if upgraded == legacy:
            pytest.fail("password upgrade was not retained", pytrace=False)


@pytest.mark.parametrize("operation", ["register", "login", "unknown", "change_password"])
async def test_cancelled_hash_workers(host, browser, data, monkeypatch, caplog, operation):
    from shared_authentication._store import passwords

    headers = await csrf(browser)
    await browser.post("/auth/register", headers=headers, json=data)
    attempted = {**data, "email": "missing@example.org"} if operation == "unknown" else data

    async def run():
        if operation == "change_password":
            return await host[1].change_password(1, data["password"])
        path = "register" if operation == "register" else "login"
        return await browser.post(f"/auth/{path}", headers=headers, json=attempted)

    # Hold actual executor threads open after the requesting tasks have been cancelled.
    loop = asyncio.get_running_loop()
    entered = asyncio.Queue()
    release = threading.Event()
    failure = "worker-error-must-be-retrieved"

    def blocked(*args):
        loop.call_soon_threadsafe(entered.put_nowait, True)
        if not release.wait(timeout=10):
            raise TimeoutError
        raise RuntimeError(failure)

    submitted = []
    submit = loop.run_in_executor

    def track(executor, func, *args):
        if func is not blocked:
            return submit(executor, func, *args)
        future = submit(pool, func, *args)
        submitted.append(future)
        return future

    unhandled = []
    original = loop.get_exception_handler()
    loop.set_exception_handler(lambda _, context: unhandled.append(context.get("message")))
    pending = []
    try:
        with ThreadPoolExecutor(max_workers=2) as pool, monkeypatch.context() as patch:
            patch.setattr(loop, "run_in_executor", track)
            patch.setattr(passwords, "hash", blocked)
            patch.setattr(passwords, "verify_and_update", blocked)
            for _ in range(2):
                task = asyncio.create_task(run())
                pending.append(task)
                await asyncio.wait_for(entered.get(), timeout=5)
                task.cancel()
                task.cancel()
                with pytest.raises(asyncio.CancelledError):
                    await task
            # This call uses the same slots but never needs a limiter reservation.
            pending.append(asyncio.create_task(host[1].change_password(1, data["password"])))
            with pytest.raises(TimeoutError):
                await asyncio.wait_for(entered.get(), timeout=0.2)
            release.set()
            assert len(submitted) == 2
            with pytest.raises(RuntimeError, match=failure):
                await asyncio.wait_for(pending[-1], timeout=5)
            await asyncio.wait_for(entered.get(), timeout=5)
        assert len(submitted) == 3
        submitted.clear()
        await asyncio.wait_for(login(browser, data, False), timeout=5)
        assert not unhandled
        if failure in caplog.text:
            pytest.fail("cancelled worker failure was logged", pytrace=False)
    finally:
        release.set()
        await asyncio.gather(*pending, return_exceptions=True)
        loop.set_exception_handler(original)


@pytest.mark.parametrize(
    ("unicode_address", "equivalent", "distinct"),
    [
        ("Reader@faß.example.org", "reader@xn--fa-hia.example.org", "reader@fass.example.org"),
        ("Straße@example.org", "straße@example.org", "strasse@example.org"),
    ],
)
async def test_international_identity(host, browser, unicode_address, equivalent, distinct):
    headers = await csrf(browser)
    first = PrivateFields(email=unicode_address, password=secrets.token_urlsafe())
    alias = PrivateFields(email=equivalent, password=secrets.token_urlsafe())
    second = PrivateFields(email=distinct, password=secrets.token_urlsafe())
    for payload in (first, alias, second):
        result = await browser.post("/auth/register", headers=headers, json=payload)
        assert result.status_code == 202
    async with host[2]() as db:
        stored = (await db.scalars(select(ACCOUNTS.c.email))).all()
        assert sorted(stored) == sorted([equivalent, distinct])
    for payload, expected in [(first, equivalent), (second, distinct)]:
        result = await browser.post("/auth/login", headers=await csrf(browser), json=payload)
        assert result.status_code == 200
        assert result.json()["email"] == expected
        assert (await browser.get("/auth/me")).json()["email"] == expected
    headers = await csrf(browser)
    for _ in range(5):
        failed = await browser.post("/auth/login", headers=headers, json=alias)
        assert failed.status_code == 401
    blocked = await browser.post("/auth/login", headers=headers, json=first)
    assert blocked.status_code == 429
    allowed = await browser.post("/auth/login", headers=headers, json=second)
    assert allowed.status_code == 200


@pytest.mark.parametrize("failure", ["before_commit", "commit"])
async def test_registration_rollback_after_insert(host, browser, data, failure):
    sessions = host[2]
    engine = sessions.kw["bind"]
    headers = await csrf(browser)

    class RegistrationSession(Session):
        pass

    sessions.configure(sync_session_class=RegistrationSession)
    inserted = False

    def observe_insert(conn, cursor, statement, parameters, context, many):
        nonlocal inserted
        if context.isinsert and "auth_accounts" in statement:
            inserted = True

    def reject_commit(target):
        if inserted and not target.in_nested_transaction():
            raise SQLAlchemyError("simulated commit failure")

    source = RegistrationSession if failure == "before_commit" else engine.sync_engine
    event.listen(engine.sync_engine, "after_cursor_execute", observe_insert)
    event.listen(source, failure, reject_commit)
    try:
        result = await browser.post("/auth/register", headers=headers, json=data)
        assert inserted
        assert result.status_code == 503
        no_cookie(result)
    finally:
        event.remove(source, failure, reject_commit)
        event.remove(engine.sync_engine, "after_cursor_execute", observe_insert)
    await engine.dispose()
    async with sessions() as db:
        assert await db.scalar(select(ACCOUNTS.c.id)) is None
    retry = PrivateFields(email=data["email"], password=secrets.token_urlsafe())
    result = await browser.post("/auth/register", headers=headers, json=retry)
    assert result.status_code == 202
    old = await browser.post("/auth/login", headers=headers, json=data)
    assert old.status_code == 401
    await login(browser, retry, False)


async def test_simultaneous_registration_keeps_one_account(host, browser, data):
    other = PrivateFields(email=data["email"].lower(), password=secrets.token_urlsafe())
    headers = await csrf(browser)
    responses = await asyncio.gather(
        *(browser.post("/auth/register", headers=headers, json=body) for body in (data, other))
    )
    assert [r.status_code for r in responses] == [202, 202]
    async with host[2]() as db:
        assert len((await db.scalars(select(ACCOUNTS.c.id))).all()) == 1
    statuses = []
    for body in (data, other):
        result = await browser.post("/auth/login", headers=await csrf(browser), json=body)
        statuses.append(result.status_code)
    assert sorted(statuses) == [200, 401]


async def test_unrelated_integrity_error_is_not_a_duplicate(host, browser, data):
    async with host[2].begin() as db:
        connection = await db.connection()
        await connection.exec_driver_sql(
            "CREATE TRIGGER reject_insert BEFORE INSERT ON auth_accounts "
            "BEGIN SELECT RAISE(ABORT, 'registration unavailable'); END"
        )
    result = await browser.post("/auth/register", headers=await csrf(browser), json=data)
    assert result.status_code == 503
    no_cookie(result)
    async with host[2]() as db:
        assert await db.scalar(select(ACCOUNTS.c.id)) is None


async def test_public_email_roundtrip_after_ascii_lowercase(host, browser, data):
    # Capital J has no precomposed form with caron. Lowercase j does.
    original = "J\u030c@faß.example.org"
    canonical = "\u01f0@xn--fa-hia.example.org"
    first = PrivateFields(data, email=original)
    headers = await csrf(browser)
    created = await browser.post("/auth/register", headers=headers, json=first)
    assert created.status_code == 202
    logged_in = await browser.post("/auth/login", headers=headers, json=first)
    assert logged_in.status_code == 200
    public = (await browser.get("/auth/me")).json()
    again = await browser.post(
        "/auth/login", headers=await csrf(browser), json=PrivateFields(data, email=public["email"])
    )
    assert again.status_code == 200
    if not logged_in.json() == public == again.json() == {"id": 1, "email": canonical}:
        pytest.fail("inconsistent public identity", pytrace=False)

    headers = await csrf(browser)
    variants = (original, canonical, "j\u030c@faß.example.org")
    for email in variants:
        duplicate = PrivateFields(email=email, password=secrets.token_urlsafe())
        result = await browser.post("/auth/register", headers=headers, json=duplicate)
        assert result.status_code == 202
    async with host[2]() as db:
        assert (await db.scalars(select(ACCOUNTS.c.email))).all() == [canonical]

    for i in range(5):
        attempt = PrivateFields(email=variants[i % len(variants)], password=secrets.token_urlsafe())
        failed = await browser.post("/auth/login", headers=headers, json=attempt)
        assert failed.status_code == 401
    assert len(host[3].history[canonical]) == 5
    for email in variants:
        blocked = await browser.post(
            "/auth/login", headers=headers, json=PrivateFields(data, email=email)
        )
        assert blocked.status_code == 429
        assert blocked.headers["retry-after"] == "600"


@pytest.mark.parametrize("name", ["window_seconds", "identifier_limit", "ip_limit"])
async def test_invalid_login_policy(name):
    for value in (None, True, False, 0, -1, 2**31, "1", 1.0, float("inf"), float("nan")):
        with pytest.raises(ValueError, match="invalid login limit"):
            create_auth(async_sessionmaker(), origin=ORIGIN, limiter=Window(), **{name: value})


@pytest.mark.parametrize(
    ("options", "expected"),
    [
        ({}, (600, 5, 30)),
        ({"window_seconds": 1200}, (1200, 5, 30)),
        ({"identifier_limit": 1}, (600, 1, 30)),
        ({"ip_limit": 2}, (600, 5, 2)),
        ({"window_seconds": 1, "identifier_limit": 1, "ip_limit": 1}, (1, 1, 1)),
        (
            dict.fromkeys(("window_seconds", "identifier_limit", "ip_limit"), 2**31 - 1),
            (2**31 - 1,) * 3,
        ),
    ],
)
async def test_limiter_arguments(host, data, options, expected):
    calls = []

    class Recorder:
        @asynccontextmanager
        async def attempt(self, identifier, ip, *, window_seconds, identifier_limit, ip_limit):
            calls.append((identifier, ip, (window_seconds, identifier_limit, ip_limit)))
            yield Attempt(retry_after=17)

    limiter = Recorder()
    for auth in (
        create_auth(host[2], origin=ORIGIN, limiter=limiter, **options),
        Auth(host[2], ORIGIN, limiter, 28800, 1800, **options),
    ):
        app = FastAPI()
        app.include_router(auth.router)
        async with client(app, "::ffff:192.0.2.5") as http:
            blocked = await http.post("/auth/login", headers=await csrf(http), json=data)
            assert blocked.status_code == 429 and blocked.headers["retry-after"] == "17"
            no_cookie(blocked)
    assert calls == [("login@example.org", "192.0.2.5", expected)] * 2


@pytest.mark.parametrize("same_identifier", [True, False])
async def test_concurrent_login_policy(host, data, same_identifier, caplog):
    limiter = Window()
    auth = create_auth(
        host[2],
        origin=ORIGIN,
        limiter=limiter,
        window_seconds=900,
        identifier_limit=1,
        ip_limit=2,
    )
    app = FastAPI()
    app.include_router(auth.router)
    async with client(app) as http:
        headers = await csrf(http)
        assert (await http.post("/auth/register", headers=headers, json=data)).status_code == 202
        wrong = secrets.token_urlsafe()
        requests = [
            http.post(
                "/auth/login",
                headers=headers,
                json=PrivateFields(
                    email=data["email"] if same_identifier else f"user{i}@example.org",
                    password=wrong,
                ),
            )
            for i in range(4)
        ]
        responses = await asyncio.gather(*requests)
        allowed = 1 if same_identifier else 2
        assert sorted(r.status_code for r in responses) == [401] * allowed + [429] * (4 - allowed)
        assert len(limiter.history["127.0.0.1"]) == allowed
        limiter.now = 899.1
        blocked = await http.post("/auth/login", headers=headers, json=data)
        assert blocked.status_code == 429 and blocked.headers["retry-after"] == "1"
        limiter.now = 900
        for phase in ("read", "write"):
            limiter.outage = phase
            failure = await http.post("/auth/login", headers=headers, json=data)
            assert failure.status_code == 503
            responses.append(failure)
        observed = caplog.text
        for result in [*responses, blocked]:
            no_cookie(result)
            assert result.headers["cache-control"] == "no-store"
            observed += result.text + str(result.headers)
        if any(
            s in observed
            for s in (data["password"], wrong, headers["X-CSRF-Token"], http.cookies[COOKIE])
        ):
            pytest.fail("sensitive value in login failure", pytrace=False)
        assert (await http.get("/auth/me")).status_code == 401
        limiter.outage = None
        await login(http, data, False)
