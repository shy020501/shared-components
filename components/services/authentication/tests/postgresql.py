"""Explicit HTTPS test for a disposable loopback PostgreSQL database without SQLite."""

import os
import secrets
from importlib.util import find_spec

import pytest
from sqlalchemy import URL
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.schema import CreateSchema, DropSchema

from .https_browser import check_https


@pytest.mark.asyncio
@pytest.mark.parametrize("custom", [False, True])
async def test_postgresql(tmp_path, monkeypatch, custom):
    assert find_spec("aiosqlite") is None
    url = URL.create(
        "postgresql+asyncpg",
        host="127.0.0.1",
        port=int(os.environ["AUTH_TEST_PG_PORT"]),
        username="auth_test",
        password=os.environ["AUTH_TEST_PG_PASSWORD"],
        database="auth_test",
    )
    # Do not pass database credentials on to the browser process.
    monkeypatch.delenv("AUTH_TEST_PG_PASSWORD")
    schema = "auth_" + secrets.token_hex(12)
    engine = create_async_engine(
        url, hide_parameters=True, connect_args={"server_settings": {"search_path": schema}}
    )
    try:
        async with engine.begin() as connection:
            await connection.execute(CreateSchema(schema))
        try:
            await check_https(engine, tmp_path, monkeypatch, custom)
        finally:
            async with engine.begin() as connection:
                await connection.execute(DropSchema(schema, cascade=True))
    finally:
        await engine.dispose()
