"""Offline HTTP contract and restart test, using a new on-disk SQLite DB."""

import asyncio
import secrets
import socket
import tempfile
from importlib.metadata import version
from pathlib import Path

from httpx import ASGITransport, AsyncClient
from server import MAX_BODY, Limiter, Policy, application, migrate
from sqlalchemy import URL, text

ORIGIN = "https://reader.example.org"
ASSETS = Path("web/dist/host")


async def check_outage(policy):
    # Bind without listening so that no local PostgreSQL instance can be contacted.
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        db = policy.database(
            URL.create(
                "postgresql+asyncpg",
                host="127.0.0.1",
                port=sock.getsockname()[1],
                username="reader",
                database="library",
            )
        )
        try:
            app = application(db, ORIGIN, ASSETS, policy=policy)
            async with AsyncClient(transport=ASGITransport(app=app), base_url=ORIGIN) as c:
                c.cookies.set("__Host-session", secrets.token_urlsafe())
                for path in ("/auth/csrf", "/auth/me", "/api/books"):
                    response = await c.get(path, headers={"Origin": ORIGIN})
                    assert response.status_code == 503
                    assert response.headers["cache-control"] == "no-store"
                    assert "set-cookie" not in response.headers
                    assert b"127.0.0.1" not in response.content and len(response.content) < 100
                assert (await c.get("/")).status_code == 200
        finally:
            await db.close()


async def check_limiter(db):
    limiter = Limiter(db)

    def attempt():
        return limiter.attempt(
            "limit@example.org", "192.0.2.1", window_seconds=60, identifier_limit=1, ip_limit=1
        )

    original = RuntimeError()
    try:
        async with attempt() as reservation:
            reservation.failed = True
            raise original
    except RuntimeError as exc:
        assert exc is original
    else:
        raise AssertionError("Lost attempt exception")
    async with attempt() as blocked:
        assert 0 < blocked.retry_after <= 60


async def check_body(c, headers):
    async def chunks():
        yield b" " * MAX_BODY
        yield b"!"
        raise AssertionError("Kept reading after the limit")

    for path in ("/auth/register", "/auth/login", "/api/books"):
        for content in (b" " * (MAX_BODY + 1), chunks()):
            result = await c.post(path, content=content, headers=headers)
            assert result.status_code == 413 and not result.content
    payload = '{"title":"책"}'.encode().ljust(MAX_BODY)
    result = await c.post(
        "/api/books", content=payload, headers={**headers, "content-type": "application/json"}
    )
    assert result.status_code == 201


async def check(directory, policy):
    url = URL.create("sqlite+aiosqlite", database=str(directory / "test.db"))
    db = policy.database(url)
    await migrate(db, 1)
    await check_limiter(db)
    app = application(db, ORIGIN, ASSETS, policy=policy)
    password = secrets.token_urlsafe()
    data = {"email": "reader@example.org", "password": password}
    book = {"title": "바다"}

    def client():
        return AsyncClient(transport=ASGITransport(app=app), base_url=ORIGIN)

    async def csrf(c):
        response = await c.get("/auth/csrf", headers={"Origin": ORIGIN})
        assert response.status_code == 200
        return {"Origin": ORIGIN, "X-CSRF-Token": response.json()["csrf_token"]}

    try:
        async with client() as c:
            assert (await c.get("http://reader.example.org/")).status_code == 400
            for path in ("/", "/main.js", "/main.css"):
                response = await c.get(path)
                assert response.status_code == 200 and response.content
                assert password not in response.text
            assert (await c.get("/server.py")).status_code == 404
            assert (await c.get("/", headers={"Host": "other.example.org"})).status_code == 400
            assert (await c.get("/api/books")).status_code == 401
            assert (await c.get("/auth/csrf")).status_code == 403
            assert not c.cookies
            before = await csrf(c)
            for _ in range(2):
                assert (
                    await c.post("/auth/register", headers=before, json=data)
                ).status_code == 202
            assert (await c.get("/api/books")).status_code == 401
            assert (await c.post("/auth/login", headers=before, json=data)).status_code == 200
            headers = await csrf(c)
            assert headers != before
            for wrong in ({}, before, {**headers, "Origin": "https://other.example.org"}):
                assert (await c.post("/api/books", headers=wrong, json=book)).status_code == 403
            for bad in ({"title": " "}, {"title": "x" * 101}, {**book, "owner": 2}):
                response = await c.post("/api/books", headers=headers, json=bad)
                assert response.status_code == 422 and not response.content
            assert (await c.post("/api/books", headers=headers, json=book)).status_code == 201
            assert (await c.post("/api/books", headers=headers, json=book)).status_code == 409
            async with db.engine.connect(), db.engine.connect():
                expected_status = 503 if policy is Policy.LIMITED else 200
                assert (await c.get("/api/books")).status_code == expected_status
            assert (await c.get("/api/books")).status_code == 200
            saved = c.cookies["__Host-session"]
        await db.close()
        db = policy.database(url)
        await migrate(db)
        await migrate(db)
        try:
            await migrate(db, 1)
        except ValueError:
            pass
        else:
            raise AssertionError("Downgrade must fail")
        async with db.transaction() as session:
            assert await session.scalar(text("SELECT max(v) FROM revisions")) == 2
        app = application(db, ORIGIN, ASSETS, policy=policy)
        async with client() as c:
            c.cookies.set("__Host-session", saved, domain="reader.example.org")
            response = await c.get("/api/books")
            assert response.json()["books"] == [{"id": 1, **book}]
            assert response.headers["cache-control"] == "no-store"
            assert (await c.post("/auth/logout", headers=headers)).status_code == 204
            assert "__Host-session" not in c.cookies
            c.cookies.set("__Host-session", saved, domain="reader.example.org")
            assert (await c.get("/api/books")).status_code == 401
            assert (await c.post("/api/books", headers=headers, json=book)).status_code == 403
        async with client() as c:
            headers = await csrf(c)
            data["email"] = "other@example.org"
            assert (await c.post("/auth/register", headers=headers, json=data)).status_code == 202
            assert (await c.post("/auth/login", headers=headers, json=data)).status_code == 200
            assert (await c.get("/api/books")).json()["books"] == []
            assert (await c.post("/api/books", headers=await csrf(c), json=book)).status_code == 201
            headers = await csrf(c)
            await check_body(c, headers)
            for raw, status, stored in (
                ("\u0085", 422, None),
                ("\u0085바다\u0085", 409, None),
                ("\u0085강\u0085", 201, "강"),
                ("\ufeff강\ufeff", 201, "\ufeff강\ufeff"),
                ("\u0085" + "숲" * 100 + "\u0085", 201, "숲" * 100),
            ):
                response = await c.post("/api/books", headers=headers, json={"title": raw})
                assert response.status_code == status
                if stored is not None:
                    assert response.json()["title"] == stored
                    rows = (await c.get("/api/books")).json()["books"]
                    assert rows[0]["title"] == stored
            for count, expected in ((100, 201), (101, 422)):
                title = "📚" * count
                response = await c.post("/api/books", headers=headers, json={"title": title})
                assert response.status_code == expected
                if expected == 201:
                    assert response.json()["title"] == title
            data["password"] = secrets.token_urlsafe()
            headers = await csrf(c)
            limit, window, ip_limit = (5, 600, 30) if policy is Policy.DEFAULT else (3, 900, 10)
            for _ in range(limit):
                assert (await c.post("/auth/login", headers=headers, json=data)).status_code == 401
        await db.close()
        db = policy.database(url)
        app = application(db, ORIGIN, ASSETS, policy=policy)
        async with client() as c:
            response = await c.post("/auth/login", headers=await csrf(c), json=data)
            assert response.status_code == 429
            assert window - 60 < int(response.headers["retry-after"]) <= window
            # Fill the IP budget across distinct identifiers. The final failure
            # is still allowed, then even a fresh identifier must be blocked.
            for index in range(ip_limit - limit + 1):
                data["email"] = f"probe{index}@example.org"
                result = await c.post("/auth/login", headers=await csrf(c), json=data)
                assert result.status_code == (429 if index == ip_limit - limit else 401)
    finally:
        await db.close()


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Assertions are required")
    assert version("shared-components-authentication") == "1.0.0"
    assert version("shared-components-database") == "0.2.0"
    assert version("aiosqlite") == "0.22.1" and version("asyncpg") == "0.32.0"
    for profile in Policy:
        asyncio.run(check_outage(profile))
        with tempfile.TemporaryDirectory() as work:
            asyncio.run(check(Path(work), profile))
        print("Verified policy", profile.value)
    print("SQLite ASGI, ownership, session rotation, migration, logout and limiter passed")
