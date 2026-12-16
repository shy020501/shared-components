import json
from contextlib import closing
from copy import deepcopy
from dataclasses import asdict
from datetime import datetime
from pathlib import Path

from ._events import AuditEvent


class MemorySink:
    """Keep independent snapshots for the lifetime of this test sink."""

    def __init__(self) -> None:
        self._events: dict[str, AuditEvent] = {}

    def append(self, event: AuditEvent) -> None:
        if event.event_id in self._events:
            raise ValueError("duplicate event ID")
        self._events[event.event_id] = deepcopy(event)

    def get(self, event_id: str) -> AuditEvent | None:
        return deepcopy(self._events.get(event_id))


class SQLiteSink:
    """Append and retrieve events in a dedicated local file, one connection per call."""

    def __init__(self, path: str | Path) -> None:
        if not path or str(path) == ":memory:":
            raise ValueError("expected a SQLite file path")
        self._path = Path(path).absolute()
        with closing(self._connect()) as db, db:
            db.execute(
                "CREATE TABLE IF NOT EXISTS audit_events ("
                "event_id TEXT PRIMARY KEY NOT NULL, payload TEXT NOT NULL)"
            )

    def _connect(self):
        import sqlite3

        return sqlite3.connect(self._path)

    def append(self, event: AuditEvent) -> None:
        data = asdict(event)
        data["occurred_at"] = event.occurred_at.isoformat()
        # ASCII escapes would conflate surrogate pairs with single non-BMP keys.
        payload = json.dumps(data, ensure_ascii=False, allow_nan=False)
        try:
            payload.encode("utf-8")
        except UnicodeEncodeError:
            raise ValueError("SQLite event strings must be valid UTF-8") from None
        with closing(self._connect()) as db, db:
            db.execute(
                "INSERT INTO audit_events (event_id, payload) VALUES (?, ?)",
                (event.event_id, payload),
            )

    def get(self, event_id: str) -> AuditEvent | None:
        with closing(self._connect()) as db:
            row = db.execute(
                "SELECT payload FROM audit_events WHERE event_id = ?", (event_id,)
            ).fetchone()
        if row is None:
            return None
        data = json.loads(row[0])
        data["occurred_at"] = datetime.fromisoformat(data["occurred_at"])
        return AuditEvent(**data)
