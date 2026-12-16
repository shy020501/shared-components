from dataclasses import dataclass, field
from datetime import datetime, timezone
from math import isfinite
from typing import Protocol
from uuid import uuid4


@dataclass(frozen=True, slots=True)
class AuditEvent:
    """A recorded action. Only explicit, caller-selected details are included."""

    event_id: str
    occurred_at: datetime
    actor: str
    action: str
    resource: str
    outcome: str
    request_id: str | None = None
    metadata: dict[str, object] | None = field(default=None, repr=False)
    before: dict[str, object] | None = field(default=None, repr=False)
    after: dict[str, object] | None = field(default=None, repr=False)


class Sink(Protocol):
    def append(self, event: AuditEvent) -> None:
        """Append once or raise. Treat the event as read-only."""
        ...


def _copy_json(value: object) -> object:
    # Avoid implicit stringification of keys and serialization of model objects.
    if value is None or type(value) in (str, int, bool):
        return value
    if type(value) is float and isfinite(value):
        return value
    if type(value) is list:
        return [_copy_json(item) for item in value]
    if type(value) is dict:
        return _snapshot(value)
    raise ValueError("expected JSON data with string keys and finite numbers")


def _snapshot(data: dict[str, object] | None) -> dict[str, object] | None:
    if data is None:
        return None
    if type(data) is not dict or any(type(key) is not str for key in data):
        raise ValueError("expected a JSON object")
    try:
        return {key: _copy_json(value) for key, value in data.items()}
    except RecursionError:
        raise ValueError("circular or deeply nested JSON data") from None


def record(
    sink: Sink,
    *,
    actor: str,
    action: str,
    resource: str,
    outcome: str,
    request_id: str | None = None,
    metadata: dict[str, object] | None = None,
    before: dict[str, object] | None = None,
    after: dict[str, object] | None = None,
) -> AuditEvent:
    """Append a new UTC event synchronously. Sink errors propagate to the caller."""
    for name, value in (
        ("actor", actor),
        ("action", action),
        ("resource", resource),
        ("outcome", outcome),
        ("request_id", request_id),
    ):
        if name == "request_id" and value is None:
            continue
        if not isinstance(value, str) or not value.strip():
            raise ValueError(f"{name} must be a non-blank string")

    event = AuditEvent(
        event_id=str(uuid4()),
        occurred_at=datetime.now(timezone.utc),
        actor=actor,
        action=action,
        resource=resource,
        outcome=outcome,
        request_id=request_id,
        metadata=_snapshot(metadata),
        before=_snapshot(before),
        after=_snapshot(after),
    )
    sink.append(event)
    return event
