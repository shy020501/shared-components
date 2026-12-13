"""Exercise the installed packages through HTTPS and compare all side effects."""

import asyncio
import secrets
import threading
from email import policy
from email.parser import BytesParser
from pathlib import Path
from tempfile import TemporaryDirectory

from admin import LoginLimiter, members, requests
from loopback import HOST, Mailbox, certificate, https, require_isolation
from shared_notification_email import MemorySender, RecipientResult, SendResult
from sqlalchemy import insert, select, update


async def login(client, name, *, password=None):
    credentials = {"email": name + "@example.org", "password": password or secrets.token_urlsafe()}

    async def csrf():
        response = await client.get("/auth/csrf")
        assert response.status_code == 200
        client.headers["X-CSRF-Token"] = response.json()["csrf_token"]

    await csrf()
    assert (await client.post("/auth/register", json=credentials)).status_code == 202
    response = await client.post("/auth/login", json=credentials)
    assert response.status_code == 200
    assert (await client.get("/auth/me")).json() == response.json()
    await csrf()
    return response.json()["id"]


async def seed(engine, owner, count, other=None):
    async with engine.begin() as db:
        await db.execute(insert(members).values(user_id=owner, org="north", role="manager"))
        if other is not None:
            await db.execute(insert(members).values(user_id=other, org="north", role="viewer"))
        for number in range(1, count + 1):
            await db.execute(
                insert(requests).values(
                    id=number,
                    owner=other if other and number == 2 else owner,
                    org="south" if other and number == 3 else "north",
                    title=f"문서 <{number}>",
                )
            )


async def approvals(engine):
    async with engine.connect() as db:
        rows = await db.execute(select(requests.c.id, requests.c.approved_by))
        return {key: actor for key, actor in rows if actor is not None}


def path(number):
    return f"/requests/{number}/approve"


async def limits():
    limiter = LoginLimiter()

    async def fail(account, ip):
        async with limiter.attempt(
            account, ip, window_seconds=600, identifier_limit=1, ip_limit=2
        ) as attempt:
            await asyncio.sleep(0)
            if not attempt.retry_after:
                attempt.failed = True
            return attempt.retry_after

    allowed, blocked = sorted(await asyncio.gather(fail("a", "x"), fail("a", "x")))
    assert allowed == 0 < blocked <= 600
    assert await fail("a", "y") > 0
    assert await fail("b", "x") == 0
    assert await fail("c", "x") > 0


async def boundaries(folder, keys):
    def policy_check(actor, action, resource, context):
        if resource.id == 4:
            raise ValueError("private-policy-error")
        return True

    sender = MemorySender()
    async with https(folder, keys, sender, extra_policies=[policy_check]) as (engine, client):
        async with client() as first, client() as second:
            for route in ("/docs", "/redoc", "/docs/oauth2-redirect", "/openapi.json"):
                assert (await first.get(route)).status_code == 404
            owner = await login(first, "first")
            other = await login(second, "second")
            assert owner != other
            assert (await first.post(path(1))).status_code == 403  # missing membership
            await seed(engine, owner, 5, other)
            for invalid in (0, 2**63):
                assert (await first.post(path(invalid))).status_code == 422
            for key in ("Origin", "X-CSRF-Token", "Cookie"):
                request = first.build_request("POST", path(1))
                del request.headers[key]
                assert (await first.send(request)).status_code == 403
            for user, number, headers in (
                (first, 2, {}),  # wrong owner in the same organization
                (second, 2, {}),  # owner without permission
                (first, 3, {}),  # own request in another organization
                (first, 4, {}),  # policy exception
                (first, 99, {}),  # missing resource
                (first, 1, {"Origin": "https://other.invalid"}),
                (first, 1, {"X-CSRF-Token": second.headers["X-CSRF-Token"]}),
            ):
                response = await user.post(
                    path(number),
                    headers=headers,
                    json={"role": "manager", "org": "north", "user_id": owner, "owner": owner},
                )
                assert response.status_code == 403 and "private" not in response.text
                assert await approvals(engine) == {} and not sender.messages

            async with engine.begin() as db:
                await db.exec_driver_sql(
                    "CREATE TRIGGER abort_write BEFORE UPDATE ON requests "
                    "BEGIN SELECT RAISE(ABORT, 'private-db-error'); END"
                )
            response = await first.post(path(1))
            assert response.status_code == 503 and "private" not in response.text
            assert await approvals(engine) == {} and not sender.messages
            async with engine.begin() as db:
                await db.exec_driver_sql("DROP TRIGGER abort_write")

            # Concurrent submissions for a single request produce one transition.
            results = await asyncio.gather(first.post(path(1)), first.post(path(1)))
            assert sorted(r.status_code for r in results) == [200, 409]
            assert await approvals(engine) == {1: owner}
            assert len(sender.messages) == 1 and sender.messages[0].text == "승인 완료 · 문서 <1>"

            async with engine.begin() as db:
                await db.execute(
                    update(members).where(members.c.user_id == other).values(role="manager")
                )
            assert (await second.post(path(2))).status_code == 200
            cookie = first.cookies["__Host-session"]
            assert (await first.post("/auth/logout")).status_code == 204
            replay = await first.post(path(5), headers={"Cookie": "__Host-session=" + cookie})
            assert replay.status_code == 403
            assert await approvals(engine) == {1: owner, 2: other}
            assert len(sender.messages) == 2 and sender.messages[1].text == "승인 완료 · 문서 <2>"


class SessionQueue(asyncio.Lock):
    """Observe both arrivals before releasing the FIFO lock to the first request."""

    def __init__(self):
        super().__init__()
        self.waiting = asyncio.Queue()
        self.at_release = []
        self.observe = None

    async def acquire(self):
        if self.locked():
            self.waiting.put_nowait(None)
        return await super().acquire()

    async def __aexit__(self, *exc):
        try:
            if self.observe is not None:
                self.at_release.append(await self.observe())
        finally:
            await super().__aexit__(*exc)


async def session_race(folder, keys, revoke, approve_first):
    order = SessionQueue()
    sender = MemorySender()
    async with (
        https(folder, keys, sender, session_lock=order) as (engine, client),
        client() as user,
    ):
        password = secrets.token_urlsafe()
        owner = await login(user, "race", password=password)
        await seed(engine, owner, 1)
        credentials = {"email": "race@example.org", "password": password}
        discard = user.build_request(
            "POST", "/auth/" + revoke, json=credentials if revoke == "login" else None
        )
        approve = user.build_request("POST", path(1))
        queue = (approve, discard) if approve_first else (discard, approve)
        async with asyncio.timeout(10), asyncio.TaskGroup() as group:
            async with order:
                tasks = {}
                for req in queue:
                    tasks[req] = group.create_task(user.send(req))
                    await order.waiting.get()
            # Start observing before yielding control to the two queued requests.
            order.observe = lambda: approvals(engine)
        assert tasks[discard].result().status_code == (204 if revoke == "logout" else 200)
        assert tasks[approve].result().status_code == (200 if approve_first else 403)
        expected = {1: owner} if approve_first else {}
        assert order.at_release == [expected, expected]
        assert await approvals(engine) == expected
        assert len(sender.messages) == int(approve_first)


class BlockingSender(MemorySender):
    def __init__(self):
        super().__init__()
        self.loop = asyncio.get_running_loop()
        self.started = asyncio.Event()
        self.resume = threading.Event()
        self.busy = threading.Lock()

    def send(self, message):
        if not self.busy.acquire(blocking=False):
            raise RuntimeError("overlapping submissions")
        try:
            self.loop.call_soon_threadsafe(self.started.set)
            assert self.resume.wait(10)
            return super().send(message)
        finally:
            self.busy.release()


async def parallel_approvals(folder, keys):
    sender = BlockingSender()
    async with https(folder, keys, sender) as (engine, client), client() as user:
        owner = await login(user, "multiple")
        await seed(engine, owner, 2)
        async with asyncio.timeout(10), asyncio.TaskGroup() as group:
            first = group.create_task(user.post(path(1)))
            try:
                await sender.started.wait()
                second = group.create_task(user.post(path(2)))
                while await approvals(engine) != {1: owner, 2: owner}:
                    await asyncio.sleep(0.01)
                assert not first.done() and not second.done()
            finally:
                sender.resume.set()
        assert first.result().status_code == second.result().status_code == 200
        assert [m.text for m in sender.messages] == ["승인 완료 · 문서 <1>", "승인 완료 · 문서 <2>"]


class LocalSender:
    def __init__(self):
        self.calls = 0

    def send(self, message):
        self.calls += 1
        if self.calls == 2:
            raise RuntimeError("private-sender-error")
        return SendResult(
            "unknown",
            (RecipientResult(0, "rejected", 550), RecipientResult(1, "unknown", None)),
            "data",
        )


def receipt(response, status, error, first, second):
    assert response.status_code == 200
    assert response.json() == {
        "status": status,
        "error": error,
        "recipients": [
            {"index": i, "status": outcome, "smtp_code": code}
            for i, (outcome, code) in enumerate((first, second))
        ],
    }


async def replacement(folder, keys):
    sender = LocalSender()
    async with https(folder, keys, sender) as (engine, client), client() as user:
        owner = await login(user, "local")
        await seed(engine, owner, 2)
        receipt(await user.post(path(1)), *CASES["lost"])
        error = await user.post(path(2))
        assert error.status_code == 502 and "private" not in error.text
        assert (await user.post(path(2))).status_code == 409
        assert await approvals(engine) == {1: owner, 2: owner} and sender.calls == 2


OK = ("accepted", 250)
NO = ("rejected", 550)
DATA_NO = ("rejected", 554)
FAIL = ("failed", None)
CASES = {
    "accepted": ("accepted", None, OK, OK),
    "partial": ("partial", "recipients", NO, OK),
    "refused": ("rejected", "recipients", NO, NO),
    "rejected": ("rejected", "data", DATA_NO, DATA_NO),
    "failed": ("failed", "authentication", FAIL, FAIL),
    "lost": ("unknown", "data", NO, ("unknown", None)),
}


def mime(wire, number, rich):
    message = BytesParser(policy=policy.default).parsebytes(wire[:-3])
    assert message["From"] == "admin@example.invalid"
    assert message["To"] == "owner@example.invalid, audit@example.invalid"
    assert message["Subject"] == "요청 처리 결과"
    assert message.get_body(("plain",)).get_content().strip() == f"승인 완료 · 문서 <{number}>"
    html = message.get_body(("html",))
    if rich:
        assert message.get_content_type() == "multipart/alternative"
        assert html.get_content().strip() == f"<p>승인 완료 · 문서 &lt;{number}&gt;</p>"
    else:
        assert html is None and message.get_content_type() == "text/plain"


async def smtp(folder, keys, security):
    peer = Mailbox(security, keys)
    rich = security == "starttls"
    async with peer.listen() as sender, https(folder, keys, sender, rich=rich) as (engine, client):
        async with client() as user:
            owner = await login(user, "smtp")
            await seed(engine, owner, len(CASES))
            assert (
                await user.post(path(1), headers={"Origin": "https://other.invalid"})
            ).status_code == 403
            assert not peer.sessions and not await approvals(engine)
            for number, (case, expected) in enumerate(CASES.items(), 1):
                peer.case = case
                response = await user.post(path(number))
                assert len(peer.sessions) == number
                await peer.sessions[-1]
                receipt(response, *expected)
                assert (await user.post(path(number))).status_code == 409
                assert len(peer.sessions) == number
                assert await approvals(engine) == dict.fromkeys(range(1, number + 1), owner)
    assert len(peer.sessions) == 6 and len(peer.bodies) == 4
    assert peer.accepted == ["accepted", "partial", "lost"]
    for body, number in zip(peer.bodies, [1, 2, 4, 6], strict=True):
        mime(body, number, rich)


async def failed_session(keys):
    class PeerError(Exception):
        pass

    class FaultyMailbox(Mailbox):
        async def dialogue(self, reader, writer):
            writer.write(b"220 test.invalid\r\n")
            await writer.drain()
            if len(self.sessions) == 1:
                raise PeerError
            # Keep the second connection active until the listener shuts down.
            assert await reader.read() == b""
            await asyncio.sleep(0)

    peer = FaultyMailbox("starttls", keys)
    clients = []
    try:
        async with peer.listen():
            for _ in range(2):
                reader, writer = await asyncio.open_connection(HOST, peer.port)
                clients.append((reader, writer))
                assert await reader.readline() == b"220 test.invalid\r\n"
            assert not peer.sessions[1].done()
    except PeerError:
        assert len(peer.sessions) == 2 and all(task.done() for task in peer.sessions)
        assert peer.sessions[1].exception() is None and not peer.connections
        for reader, _ in clients:
            assert await reader.read() == b""
    else:
        raise AssertionError("SMTP session failure was swallowed")
    finally:
        for _, writer in clients:
            writer.close()
            await writer.wait_closed()


async def main():
    require_isolation()
    await limits()
    with TemporaryDirectory() as temporary:
        root = Path(temporary)
        keys = certificate(root)
        await failed_session(keys)
        for revoke in ("logout", "login"):
            for approve_first in (False, True):
                folder = root / f"{revoke}-{approve_first}"
                folder.mkdir()
                await session_race(folder, keys, revoke, approve_first)
        await parallel_approvals(root, keys)
        for name in ("permissions", "replacement", "tls", "starttls"):
            folder = root / name
            folder.mkdir()
            if name == "permissions":
                await boundaries(folder, keys)
            elif name == "replacement":
                await replacement(folder, keys)
            else:
                await smtp(folder, keys, name)


if __name__ == "__main__":
    asyncio.run(main())
