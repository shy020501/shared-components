"""Run in the isolated wheel consumer, also reused against PostgreSQL."""

import asyncio
import hashlib
from contextlib import asynccontextmanager
from importlib.metadata import version
from pathlib import Path

from aiohttp import ClientSession
from api import serve
from sqlalchemy import text


def check_lock():
    lock = Path(__file__).with_name("runtime.lock").read_text().splitlines()
    for pin in lock:
        distribution, expected = pin.split("==")
        assert version(distribution) == expected, distribution


@asynccontextmanager
async def client(backend):
    async with serve(backend) as address, ClientSession(address) as http:
        yield http


async def put(http, name, data=b"sample"):
    async with http.put(f"/results/{name}", data=data) as response:
        assert response.status == 202
        return (await response.json())["task"]


async def wait(http, task, status="succeeded"):
    async with asyncio.timeout(120):
        while True:
            async with http.get(f"/tasks/{task}") as response:
                assert response.status == 200
                view = await response.json()
            if view["status"] not in {"queued", "running"}:
                assert view["status"] == status, (task, view)
                if status == "succeeded":
                    assert view["progress"] == 100
                return
            await asyncio.sleep(0.01)


async def check_result(http, name, data=b"sample"):
    async with http.get(f"/results/{name}") as response:
        if data is None:
            assert response.status == 404
        else:
            assert response.status == 200
            assert response.headers["X-SHA256"] == hashlib.sha256(data).hexdigest()
            assert await response.read() == data


async def audit(backend, expected):
    async with backend.db.sessions() as session:
        rows = (await session.execute(text("SELECT * FROM uploads"))).all()
    assert len(rows) == len(expected)
    assert {row.request_id for row in rows} == expected
    assert all(row.state == "complete" for row in rows)
    assert len({row.object_key for row in rows}) == len(rows)
    assert {p.name for p in backend.objects.iterdir()} == {r.object_key for r in rows} | {"shared"}
    assert backend.store.get("shared") == b"preserve"
    for row in rows:
        assert backend.store.stat(row.object_key).size_bytes == row.size_bytes
        with (backend.objects / row.object_key).open("rb") as stream:
            assert hashlib.file_digest(stream, "sha256").hexdigest() == row.digest


async def basic(backend):
    backend.store.put("shared", b"preserve")
    async with client(backend) as http:
        await check_result(http, "basic", None)
        task, duplicate = await asyncio.gather(put(http, "basic"), put(http, "basic"))
        assert task != duplicate
        await wait(http, task)
        await wait(http, duplicate)
        await wait(http, await put(http, "basic", b"different"), "failed")
        await check_result(http, "basic")
        await wait(http, await put(http, "empty", b""))
        await check_result(http, "empty", b"")
        await audit(backend, {"basic", "empty"})
        return task
