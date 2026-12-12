"""Offline HTTP contract and restart test, using a new on-disk SQLite DB."""

import asyncio
import secrets
import tempfile
from pathlib import Path

from httpx import ASGITransport, AsyncClient
from server import application, migrate
from shared_database import Database
from sqlalchemy import URL, text

ORIGIN = "https://reader.example.org"
ASSETS = Path("web/dist/host")


async def check(directory):
    url = URL.create("sqlite+aiosqlite", database=str(directory / "test.db"))
    db = Database(url)
    await migrate(db, 1)
    app = application(db, ORIGIN, ASSETS)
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
            saved = c.cookies["__Host-session"]
        await db.close()
        db = Database(url)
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
        app = application(db, ORIGIN, ASSETS)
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
            data["password"] = secrets.token_urlsafe()
            headers = await csrf(c)
            for _ in range(5):
                assert (await c.post("/auth/login", headers=headers, json=data)).status_code == 401
        await db.close()
        db = Database(url)
        app = application(db, ORIGIN, ASSETS)
        async with client() as c:
            response = await c.post("/auth/login", headers=await csrf(c), json=data)
            assert response.status_code == 429 and int(response.headers["retry-after"]) > 0
    finally:
        await db.close()


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Assertions are required")
    with tempfile.TemporaryDirectory() as work:
        asyncio.run(check(Path(work)))
    print("SQLite ASGI, ownership, session rotation, migration, logout and limiter passed")
