"""A disposable, single-process ASGI host. No network or external database."""

import asyncio
import json
import math
import secrets
import time
from collections import defaultdict
from contextlib import asynccontextmanager
from http.cookies import SimpleCookie
from importlib.util import find_spec

from fastapi import FastAPI
from shared_authentication import Attempt, create_auth, metadata
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from starlette.datastructures import Headers


class DemoLimiter:
    """Serializes attempts on one event loop. Replace with a shared store in production."""

    def __init__(self):
        self.lock = asyncio.Lock()
        self.failures = defaultdict(list)

    @asynccontextmanager
    async def attempt(self, identifier, ip, *, window_seconds, identifier_limit, ip_limit):
        async with self.lock:
            now = time.monotonic()
            retry = 0
            for key, limit in ((identifier, identifier_limit), (ip, ip_limit)):
                times = self.failures[key]
                times[:] = [t for t in times if now - t < window_seconds]
                if len(times) >= limit:
                    retry = max(retry, math.ceil(times[0] + window_seconds - now))
            attempt = Attempt(retry)
            yield attempt
            if attempt.failed:
                for key in (identifier, ip):
                    self.failures[key].append(time.monotonic())


async def main():
    origin = "https://example.org"
    sessions = async_sessionmaker()
    auth = create_auth(sessions, origin=origin, limiter=DemoLimiter())
    app = FastAPI()
    app.include_router(auth.router)

    # Send ASGI messages directly so the example requires no server or test client.
    jar = SimpleCookie()

    async def call(path, expected, token="", data=None):
        headers = {"origin": origin, "content-type": "application/json"}
        if token:
            headers["x-csrf-token"] = token
        if jar:
            headers["cookie"] = jar["__Host-session"].OutputString(attrs=[])
        scope = {
            "type": "http",
            "scheme": "https",
            "path": "/auth/" + path,
            "method": "POST" if token else "GET",
            "client": ("127.0.0.1", 0),
            "headers": Headers(headers).raw,
            "query_string": b"",
        }
        messages = []

        async def receive():
            return {"type": "http.request", "body": json.dumps(data).encode()}

        async def send(message):
            messages.append(message)

        await app(scope, receive, send)
        start, body = messages
        if start["status"] != expected:
            raise RuntimeError(f"unexpected status for {path}")
        for cookie in Headers(raw=start["headers"]).getlist("set-cookie"):
            jar.load(cookie)
        return json.loads(body["body"]) if body["body"] else None

    if find_spec("aiosqlite") is None:
        # These requests must be rejected even before the first database query.
        await call("me", 401)
        await call("login", 403, "invalid", {})
        if jar:
            raise RuntimeError("unexpected session cookie")
        print("me 401 | login 403 | SQLite demo requires [sqlite] or aiosqlite>=0.22.1,<1")
        return

    engine = create_async_engine("sqlite+aiosqlite://", hide_parameters=True)
    try:
        sessions.configure(bind=engine)
        async with engine.begin() as connection:
            await connection.run_sync(metadata.create_all)
        credentials = {"email": "reader@example.org", "password": secrets.token_urlsafe()}
        token = (await call("csrf", 200))["csrf_token"]
        await call("register", 202, token, credentials)
        user = await call("login", 200, token, credentials)
        if await call("me", 200) != user:
            raise RuntimeError("inconsistent public user")
        token = (await call("csrf", 200))["csrf_token"]
        await call("logout", 204, token)
        await call("me", 401)
        print("register 202 | login 200 | me 200 | logout 204 | me 401")
    finally:
        await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
