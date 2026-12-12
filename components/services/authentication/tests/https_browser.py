"""Run explicitly with Playwright Chromium installed."""

import asyncio
import base64
import hashlib
import secrets
import socket
from contextlib import asynccontextmanager
from datetime import datetime, timedelta

import pytest
import trustme
import uvicorn
from cryptography import x509
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from fastapi import FastAPI
from fastapi.responses import HTMLResponse
from playwright.async_api import async_playwright
from shared_authentication import create_auth, metadata
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from .support import PrivateFields, PrivateToken, Window


@asynccontextmanager
async def serve(app, listeners, tmp_path):
    cert = trustme.CA().issue_cert("127.0.0.1", "localhost")
    leaf = x509.load_pem_x509_certificate(cert.cert_chain_pems[0].bytes())
    key = leaf.public_key().public_bytes(Encoding.DER, PublicFormat.SubjectPublicKeyInfo)
    pin = base64.b64encode(hashlib.sha256(key).digest()).decode("ascii")
    with (
        cert.private_key_pem.tempfile(dir=tmp_path) as private,
        cert.cert_chain_pems[0].tempfile(dir=tmp_path) as chain,
    ):
        server = uvicorn.Server(
            uvicorn.Config(
                app,
                ssl_certfile=chain,
                ssl_keyfile=private,
                proxy_headers=False,
                access_log=False,
                log_config=None,
                lifespan="off",
            )
        )
        task = asyncio.create_task(server.serve(sockets=listeners))
        try:
            async with asyncio.timeout(10):
                while not server.started:
                    if task.done():
                        await task
                        raise RuntimeError("TLS server failed")
                    await asyncio.sleep(0.01)
            yield pin
        finally:
            server.should_exit = True
            await asyncio.wait_for(task, timeout=10)


async def call(page, path, status, token=None, data=None):
    result = await page.evaluate(
        """async ([path, token, data]) => {
        const headers = {};
        if (token) headers['X-CSRF-Token'] = token;
        if (data) headers['Content-Type'] = 'application/json';
        const result = await fetch('/auth/' + path, {
            method: ['me','csrf'].includes(path) ? 'GET' : 'POST',
            credentials: 'same-origin', headers,
            body: data ? JSON.stringify(data) : undefined
        });
        return [result.status, result.headers.get('cache-control'),
            result.status === 204 ? null : await result.json()];
    }""",
        [path, token, data],
    )
    if result[0] != status:
        pytest.fail(f"{path} returned {result[0]} instead of {status}", pytrace=False)
    if result[1] != "no-store":
        pytest.fail(f"{path} must disable caching", pytrace=False)
    return result[2]


async def csrf(page):
    return PrivateToken((await call(page, "csrf", 200))["csrf_token"])


async def cookie(page):
    cookies = await page.context.cookies()
    if len(cookies) != 1:
        pytest.fail("unexpected number of cookies", pytrace=False)
    value = PrivateFields(cookies[0])
    assert value["name"] == "__Host-session"
    assert value["httpOnly"] and value["secure"] and value["sameSite"] == "Strict"
    assert value["domain"] == "127.0.0.1" and value["path"] == "/"
    assert await page.evaluate("isSecureContext && !document.cookie")
    return value


async def exercise(browser, origin, wrong, auth, clock, limiter, custom):
    page = await browser.new_page()
    other = await browser.new_page()
    await page.goto(origin)
    await other.goto(origin)
    credentials = PrivateFields(email="user@example.org", password=secrets.token_urlsafe())
    pre = await csrf(page)
    before = await cookie(page)
    foreign = await csrf(other)
    await call(page, "me", 401)

    # Another HTTPS port shares cookies but has a different browser Origin.
    await page.goto(wrong)
    await cookie(page)
    await call(page, "login", 403, pre, credentials)
    await page.goto(origin)
    for route in ("register", "login", "logout"):
        await call(page, route, 403, None, credentials)
        await call(page, route, 403, foreign, credentials)
    await call(page, "register", 202, pre, credentials)
    await call(page, "register", 202, pre, credentials)
    if custom:
        bad = PrivateFields(credentials, password=secrets.token_urlsafe())
        await call(page, "login", 401, pre, bad)
        await call(page, "login", 429, pre, credentials)
        limiter.now = 900
        limiter.outage = "write"
        await call(page, "login", 503, pre, credentials)
        limiter.outage = None
        if (await cookie(page))["value"] != before["value"]:
            pytest.fail("rejected login replaced the session", pytrace=False)
    user = await call(page, "login", 200, pre, credentials)
    if user != {"id": 1, "email": "user@example.org"}:
        pytest.fail("unexpected login response", pytrace=False)
    first = await cookie(page)
    if before["value"] == first["value"]:
        pytest.fail("login did not rotate session", pytrace=False)
    await call(page, "logout", 403, pre)
    current = await csrf(page)
    await call(page, "login", 200, current, credentials)
    second = await cookie(page)
    if first["value"] == second["value"]:
        pytest.fail("reauthentication did not rotate session", pytrace=False)
    await call(page, "logout", 403, current)
    if await call(page, "me", 200) != user:
        pytest.fail("unexpected user response", pytrace=False)

    # A top-level navigation from another site omits the existing Strict cookie.
    await page.goto(wrong.replace("127.0.0.1", "localhost"))
    async with page.expect_navigation() as navigation:
        await page.evaluate("(url) => location.assign(url)", origin + "/auth/csrf")
    response = await navigation.value
    assert response.status == 403
    assert await response.request.header_value("sec-fetch-site") == "cross-site"
    if await response.header_value("set-cookie"):
        pytest.fail("cross-site navigation issued a cookie", pytrace=False)
    await page.goto(origin)
    if (await cookie(page))["value"] != second["value"]:
        pytest.fail("cross-site navigation replaced an authenticated session", pytrace=False)
    await call(page, "me", 200)
    replay = await browser.new_page()
    await replay.goto(origin)
    for old, token in [(before, pre), (first, current)]:
        await replay.context.add_cookies([old])
        await call(replay, "me", 401)
        await call(replay, "login", 403, token, credentials)
    await call(other, "login", 200, foreign, credentials)
    await call(page, "logout", 204, await csrf(page))
    if await page.context.cookies():
        pytest.fail("logout did not delete cookie", pytrace=False)
    await replay.context.add_cookies([second])
    await call(replay, "me", 401)
    await call(other, "me", 200)
    await call(page, "login", 200, await csrf(page), credentials)
    credentials["password"] = secrets.token_urlsafe()
    await auth.change_password(1, credentials["password"])
    for tab in (page, other):
        await call(tab, "me", 401)
        await call(tab, "login", 200, await csrf(tab), credentials)
    clock[0] += timedelta(seconds=1799)
    await call(page, "me", 200)
    clock[0] += timedelta(seconds=1)
    await call(other, "me", 401)
    await call(page, "me", 200)
    await call(other, "login", 200, await csrf(other), credentials)
    for _ in range(14):
        clock[0] += timedelta(seconds=1799)
        await call(page, "me", 200)
    clock[0] += timedelta(seconds=1799)
    await call(page, "me", 200)
    clock[0] += timedelta(seconds=14)
    await call(page, "me", 200)
    clock[0] += timedelta(seconds=1)
    await call(page, "me", 401)
    for tab in (page, other):
        await call(tab, "login", 200, await csrf(tab), credentials)
    await auth.deactivate(1)
    for tab in (page, other):
        await call(tab, "me", 401)
        assert await tab.evaluate("!localStorage.length && !sessionStorage.length")


@pytest.mark.asyncio
@pytest.mark.parametrize("custom", [False, True])
async def test_https(tmp_path, monkeypatch, custom):
    engine = create_async_engine("sqlite+aiosqlite://", hide_parameters=True)
    try:
        await check_https(engine, tmp_path, monkeypatch, custom)
    finally:
        await engine.dispose()


async def check_https(engine, tmp_path, monkeypatch, custom):
    clock = [datetime(2026, 1, 1)]
    monkeypatch.setattr("shared_authentication._store.now", lambda: clock[0])
    async with engine.begin() as db:
        await db.run_sync(metadata.create_all)
    with socket.socket() as listener, socket.socket() as alternate:
        alternate.bind(("127.0.0.1", 0))
        wrong = f"https://127.0.0.1:{alternate.getsockname()[1]}"
        listener.bind(("127.0.0.1", 0))
        origin = f"https://127.0.0.1:{listener.getsockname()[1]}"
        app = FastAPI()

        @app.get("/")
        async def index():
            return HTMLResponse("<title>Authentication test</title>")

        limiter = Window()
        options = dict(window_seconds=900, identifier_limit=1, ip_limit=2) if custom else {}
        auth = create_auth(async_sessionmaker(engine), origin=origin, limiter=limiter, **options)
        app.include_router(auth.router)
        async with serve(app, [listener, alternate], tmp_path) as pin, async_playwright() as pw:
            browser = await pw.chromium.launch(
                args=[f"--ignore-certificate-errors-spki-list={pin}"]
            )
            try:
                print("Chromium", browser.version)
                await exercise(browser, origin, wrong, auth, clock, limiter, custom)
            finally:
                await browser.close()
