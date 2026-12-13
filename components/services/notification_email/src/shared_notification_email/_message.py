import re
from dataclasses import dataclass
from typing import Literal, Protocol

_ATOM = re.compile(r"[a-zA-Z0-9!#$%&'*+/=?^_`{|}~-]+")
_LABEL = re.compile(r"[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?")
_CONTROL = re.compile(r"[\x00-\x1f\x7f-\x9f\u2028\u2029]")
# email accepts even invalid charset names, but the encoded payload must
# be ASCII. Exclude "?" (0x3f), the delimiter. An initial =XX escape may
# trigger decoding without a closing ?= if the remaining payload is ASCII.
_PAYLOAD = r"[\x20-\x3e\x40-\x7e]*"
_ENCODED_WORD = re.compile(rf"=\?[^?]*\?[bBqQ]\?(?:{_PAYLOAD}\?=|=[0-9a-fA-F]{{2}}{_PAYLOAD}\Z)")

_Outcome = Literal["accepted", "rejected", "failed", "unknown"]


def _domain(name: str) -> bool:
    return len(name) <= 253 and all(_LABEL.fullmatch(label) for label in name.split("."))


def _mailbox(value: str) -> tuple[str, str]:
    if type(value) is str and len(value) <= 254:
        local, _, domain = value.partition("@")
        if (
            len(local) <= 64
            and all(_ATOM.fullmatch(atom) for atom in local.split("."))
            and _domain(domain)
        ):
            return local, domain.lower()
    raise ValueError("invalid mailbox")


def _utf8(value: str) -> bool:
    return type(value) is str and not re.search(r"[\ud800-\udfff]", value)


@dataclass(frozen=True, slots=True, repr=False)
class Email:
    sender: str
    recipients: tuple[str, ...]
    subject: str
    text: str
    html: str | None = None

    def __post_init__(self) -> None:
        _mailbox(self.sender)
        if type(self.recipients) is not tuple or not self.recipients:
            raise ValueError("expected a nonempty tuple of recipients")
        if len({_mailbox(address) for address in self.recipients}) != len(self.recipients):
            raise ValueError("duplicate recipient")
        # Two individually harmless addresses can form one encoded word
        # across the comma in the serialized To field.
        if _ENCODED_WORD.search(self.sender) or _ENCODED_WORD.search(", ".join(self.recipients)):
            raise ValueError("ambiguous mailbox header")
        if (
            not _utf8(self.subject)
            or _CONTROL.search(self.subject)
            or _ENCODED_WORD.search(self.subject)
        ):
            raise ValueError("invalid subject")
        if not _utf8(self.text) or (self.html is not None and not _utf8(self.html)):
            raise ValueError("invalid message body")


@dataclass(frozen=True, slots=True)
class RecipientResult:
    index: int
    status: _Outcome
    smtp_code: int | None


@dataclass(frozen=True, slots=True)
class SendResult:
    status: _Outcome | Literal["partial"]
    recipients: tuple[RecipientResult, ...]
    error: str | None


class Sender(Protocol):
    def send(self, message: Email) -> SendResult: ...


class MemorySender:
    """Keep an in-process record, without contacting a server."""

    def __init__(self) -> None:
        self._messages: list[Email] = []

    @property
    def messages(self) -> tuple[Email, ...]:
        return tuple(self._messages)

    def send(self, message: Email) -> SendResult:
        if not isinstance(message, Email):
            raise ValueError("expected Email")
        self._messages.append(message)
        recipients = tuple(
            RecipientResult(index, "accepted", None) for index in range(len(message.recipients))
        )
        return SendResult("accepted", recipients, None)
