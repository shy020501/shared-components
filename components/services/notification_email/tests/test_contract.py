import inspect
from dataclasses import FrozenInstanceError, replace

import pytest
from shared_notification_email import (
    Email,
    MemorySender,
    RecipientResult,
    Sender,
    SendResult,
    SmtpSender,
)

MSG = Email("a@example.invalid", ("b@example.invalid", "B@EXAMPLE.INVALID"), "제목", "본문")


def test_memory_and_replacement(loopback_only):
    class Replacement:
        def send(self, message: Email) -> SendResult:
            assert message is MSG
            return SendResult(
                "partial",
                (
                    RecipientResult(0, "accepted", 250),
                    RecipientResult(1, "rejected", 550),
                ),
                "recipients",
            )

    def submit(sender: Sender):
        return sender.send(MSG)

    recorder = MemorySender()
    result = submit(recorder)
    assert result == SendResult(
        "accepted",
        (
            RecipientResult(0, "accepted", None),
            RecipientResult(1, "accepted", None),
        ),
        None,
    )
    snapshot = recorder.messages
    submit(recorder)
    assert snapshot == (MSG,)
    assert recorder.messages == (MSG, MSG)
    assert MemorySender().messages == ()
    assert submit(Replacement()).status == "partial"
    assert not loopback_only
    assert "본문" not in repr((recorder, snapshot))
    for obj, attr in [(MSG, "text"), (result, "status"), (result.recipients[0], "index")]:
        with pytest.raises(FrozenInstanceError):
            setattr(obj, attr, None)


def test_boundaries():
    longest = "a" * 64 + "@" + "b" * 63 + "." + "c" * 63 + "." + "d" * 53 + ".invalid"
    assert len(longest) == 254
    assert replace(MSG, sender=longest).html is None
    assert replace(MSG, text="", html="").html == ""
    SmtpSender("::1", 1, timeout=0.01)
    SmtpSender("mail.example.invalid", 65535, timeout=1)
    params = inspect.signature(SmtpSender).parameters
    assert {key: p.default for key, p in params.items() if p.kind == p.KEYWORD_ONLY} == {
        "security": "tls",
        "timeout": 10.0,
        "username": None,
        "password": None,
        "ca_file": None,
    }


@pytest.mark.parametrize(
    "changes",
    [
        {"sender": value}
        for value in [
            None,
            "",
            "bad",
            "bad@a@b",
            "a.@b",
            "a..b@c",
            ".a@b",
            "a@.invalid",
            "a@-bad.invalid",
            "a@bad-.invalid",
            "a@a_b.invalid",
            "한글@a.invalid",
            "a@b\r\nBcc: secret",
            "a@b\x00",
            "a@b, c@d",
            "Name <a@b>",
            "a b@c",
            "x" * 65 + "@test.invalid",
            "x@" + "a" * 64 + ".invalid",
            "x@" + ("a" * 62 + ".") * 4 + "z",
            "=?utf-8?q?secret?=@test.invalid",
            "=??q?notice?=@unit.invalid",
            "=??q?=09@unit.invalid",
        ]
    ]
    + [
        {"recipients": value}
        for value in [
            (),
            [],
            ["a@b"],
            "a@b",
            ("a@b", "a@B"),
            ("a@b", None),
            ("=??q?Ab?=@unit.invalid", "Ab@unit.invalid"),
            ("=?xyz?Q?@unit.invalid", "abc?=@unit.invalid"),
            ("a@b\nsecret",),
        ]
    ]
    + [
        {"subject": value}
        for value in [
            None,
            b"bytes",
            "secret\r",
            "secret\nBcc:",
            "secret\x00",
            "secret\t",
            "secret\x7f",
            "secret\x85",
            "secret\u2028",
            "secret\u2029",
            "secret\ud800",
            "=?utf-8?q?secret=0D=0ABcc=3A?=",
            "=??q?A=09B?=",
            "=?utf 8?q?notice?=",
            "=??q?=09",
            "=??B?CQ==?=",
            "=?utf-8?Q?=0A",
            "=?문자셋?Q?secret?=",
            "=?utf-8?Q?안내?= =??q?A=09B?=",
            "=?utf-8?Q?=0A?= =?utf-8?B?café?=",
            "=?utf-8?Q?=0A?=한글",
        ]
    ]
    + [{"text": None}, {"html": 123}, {"html": "\udfff"}, {"text": "\ud800"}],
)
def test_invalid_message(changes, loopback_only):
    with pytest.raises(ValueError) as info:
        replace(MSG, **changes)
    assert "secret" not in repr(info.value)
    assert info.value.__context__ is None and info.value.__cause__ is None
    assert not loopback_only


@pytest.mark.parametrize(
    "changes",
    [{"host": h} for h in [None, "", "a b", "127.0.0.999", "mail:25", "a\r\nsecret", "user@host"]]
    + [{"port": p} for p in [True, 0, -1, 65536, 25.0, "25"]]
    + [{"timeout": t} for t in [None, True, 0, -1, "2", float("inf"), float("nan"), 10**1000]]
    + [
        {"security": "plain"},
        {"security": None},
        {"security": []},
        {"username": "secret"},
        {"password": "secret"},
        {"username": "", "password": "secret"},
        {"username": 1, "password": "secret"},
        {"username": "u", "password": "\nsecret"},
        {"username": "u", "password": "암호"},
        {"ca_file": ""},
        {"ca_file": 1},
        {"ca_file": "secret\0"},
        {"ca_file": "missing-secret.pem"},
    ],
)
def test_invalid_settings(changes, loopback_only):
    with pytest.raises(ValueError) as info:
        SmtpSender(**({"host": "127.0.0.1", "port": 25} | changes))
    assert "secret" not in repr(info.value)
    assert info.value.__context__ is None and info.value.__cause__ is None
    assert not loopback_only


def test_invalid_message_at_submission(loopback_only):
    for sender in (SmtpSender("127.0.0.1", 1), MemorySender()):
        with pytest.raises(ValueError, match="expected Email"):
            sender.send("secret")
    assert not loopback_only
