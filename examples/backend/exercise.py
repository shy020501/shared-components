"""One invocation per non-root container, with fresh DB sessions and task state."""

import asyncio
import hashlib
import os
import resource
import sys
from pathlib import Path
from stat import S_IMODE

from backend import CHUNK, database, migrate, open_backend
from checks import audit, basic, check_lock, check_result, client, put, wait
from failures import failures
from postgres import Probe, commit_cases, crash, install_probe, instrument
from sqlalchemy import URL, text
from streams import streams

MIB = 1024 * 1024
MEMORY = Path("/sys/fs/cgroup")
STANDARD = {
    "basic",
    "empty",
    "collision",
    "storage",
    "integrity",
    "rollback",
    "cancel",
    "worker",
    "encoded",
    "upload",
    "shutdown",
    "pending",
    "unavailable",
    "removed",
    "delete",
    "body",
    "inflight",
    "lost",
    "ack",
}
CRASHES = ["partial", "saved", "durable"]


def permissions(backend, key):
    for path, mode in ((backend.objects, 0o700), (backend.objects / key, 0o600)):
        info = path.lstat()
        assert info.st_uid == os.getuid() and S_IMODE(info.st_mode) == mode


async def start(db, root):
    await migrate(db)
    await install_probe(db)
    async with db.sessions() as session:
        print("PostgreSQL", await session.scalar(text("SHOW server_version")))
    async with open_backend(db, root) as backend:
        task = await basic(backend)
        (root / "task").write_text(task)
        permissions(backend, (await backend.result("basic")).object_key)
    expected = {"basic", "empty"}
    await failures(db, root, expected)
    await commit_cases(db, root, expected)
    assert expected == STANDARD


class KillWriter(Probe):
    def save(self, key, source, size, digest):
        if sys.argv[1] == "partial":
            # Interrupt before the atomic publish operation. Never touch the
            # temporary name from another process while the writer is live.
            def before_link(event, args):
                if event == "os.link" and args[1] == key:
                    crash()

            sys.addaudithook(before_link)
        super().save(key, source, size, digest)
        if sys.argv[1] == "saved":
            crash()


async def interrupt(db, root, name):
    async with open_backend(db, root, KillWriter) as backend, client(backend) as http:
        task = await put(http, name)
        await wait(http, task)
        raise AssertionError("crash point missed")


async def restart(db, root, name):
    await migrate(db)
    async with db.sessions() as session:
        row = (
            await session.execute(text("SELECT * FROM uploads WHERE request_id=:id"), {"id": name})
        ).one()
    objects = root / "objects"
    assert row.state == ("complete" if name == "durable" else "writing")
    assert (objects / row.object_key).exists() == (name != "partial")
    assert bool(list(objects.glob(".shared-storage-*.tmp"))) == (name == "partial")
    print("before recovery", name, row.state, "published", (objects / row.object_key).exists())
    async with open_backend(db, root) as backend, client(backend) as http:
        assert list(root.glob("scratch-*")) == [backend.scratch]
        async with http.get("/tasks/" + (root / "task").read_text()) as response:
            assert response.status == 404
        await check_result(http, "basic")
        permissions(backend, (await backend.result("basic")).object_key)
        await check_result(http, name, b"sample" if name == "durable" else None)
        await wait(http, await put(http, name))
        await check_result(http, name)
        saved = await backend.result(name)
        assert (row.object_key == saved.object_key) == (name == "durable")
        await audit(backend, STANDARD | set(CRASHES[: CRASHES.index(name) + 1]))
    print("restart", name, "verified permissions, task loss, DB and objects")


async def transfer(db, root, mib):
    name = f"stream-{mib}"
    sent, received = hashlib.sha256(), hashlib.sha256()

    async def generate():
        for index in range(mib):
            chunk = index.to_bytes(4) * (CHUNK // 4)
            sent.update(chunk)
            yield chunk
            if index == 1:
                await check_result(http, name, None)

    async with open_backend(db, root) as backend, client(backend) as http:
        task = await put(http, name, generate())
        await wait(http, task)
        total = 0
        async with http.get(f"/results/{name}") as response:
            assert response.status == 200 and response.content_length == mib * MIB
            async for chunk in response.content.iter_chunked(CHUNK):
                received.update(chunk)
                total += len(chunk)
            assert response.headers["X-SHA256"] == sent.hexdigest() == received.hexdigest()
        assert total == mib * MIB
        expected = STANDARD | set(CRASHES) | {"stream-64", name}
        if mib == 1024:
            expected.add("clients-64")
        await audit(backend, expected)
    before = len(list(Path("/proc/self/fd").iterdir()))
    async with open_backend(db, root) as backend:
        replay = await streams(backend, mib, sent.hexdigest())
        await audit(backend, expected | {replay})
    after = len(list(Path("/proc/self/fd").iterdir()))
    print("client descriptors before/after", before, after)
    assert after <= before

    rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    peak = int((MEMORY / "memory.peak").read_text())
    events = dict(line.split() for line in (MEMORY / "memory.events").read_text().splitlines())
    print(
        f"bytes={total} sha256={sent.hexdigest()} chunk_limit={CHUNK} "
        f"rss_KiB={rss} memory_peak_bytes={peak} oom={events['oom']} killed={events['oom_kill']}"
    )
    assert rss < 128 * 1024 and 0 < peak
    assert events["oom"] == events["oom_kill"] == "0"


async def main(action):
    root = Path(os.environ["STORAGE_ROOT"])
    assert os.getuid() == os.getgid() == 10001 and os.path.ismount(root)
    assert int((MEMORY / "memory.max").read_text()) == 256 * MIB
    print(sys.version.split()[0], "uid", os.getuid(), action)
    password = Path(os.environ["PASSWORD_FILE"]).read_text(encoding="ascii")
    db = database(
        URL.create(
            "postgresql+asyncpg",
            username="postgres",
            password=password,
            host=os.environ["DB_HOST"],
            database="postgres",
        )
    )
    instrument(db)
    try:
        if action == "start":
            await start(db, root)
        elif action in CRASHES:
            await interrupt(db, root, action)
        elif action.startswith("restart-"):
            await restart(db, root, action.removeprefix("restart-"))
        else:
            await transfer(db, root, int(action))
    finally:
        pool = db.engine.pool
        await db.close()
        assert pool.checkedout() == pool.checkedin() == 0


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("assertions required")
    check_lock()
    asyncio.run(main(sys.argv[1]))
