"""Exercise the installed packages through HTTPS and compare all side effects."""

import asyncio
import secrets
from email import policy
from email.parser import BytesParser
from pathlib import Path
from tempfile import TemporaryDirectory

from admin import LoginLimiter, members, requests
from loopback import Mailbox, certificate, https, require_isolation
from shared_notification_email import MemorySender, RecipientResult, SendResult
from sqlalchemy import insert, select, update


async def login(client, name):
    credentials = {"email": name + "@example.org", "password": secrets.token_urlsafe()}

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


async def main():
    require_isolation()
    await limits()
    with TemporaryDirectory() as temporary:
        root = Path(temporary)
        keys = certificate(root)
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
