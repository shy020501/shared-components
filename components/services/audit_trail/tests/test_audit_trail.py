import sqlite3
from contextlib import closing
from datetime import datetime, timezone
from uuid import UUID

import pytest
from shared_audit_trail import AuditEvent, MemorySink, SQLiteSink, record

ACTION = dict(actor="user:7", action="approve", resource="order:42", outcome="success")


def test_record_only_explicit_fields(monkeypatch, tmp_path):
    monkeypatch.setenv("PASSWORD", "private-password")
    monkeypatch.setenv("ACCESS_TOKEN", "private-token")
    sink = MemorySink()
    start = datetime.now(timezone.utc)
    first = record(sink, **ACTION)
    second = record(sink, **ACTION)

    assert UUID(first.event_id).version == 4
    assert first.event_id != second.event_id
    assert first.occurred_at.tzinfo is timezone.utc
    assert start <= first.occurred_at <= datetime.now(timezone.utc)
    assert first == AuditEvent(first.event_id, first.occurred_at, **ACTION)
    assert sink.get(first.event_id) == first
    assert sink.get(second.event_id) == second

    path = tmp_path / "audit.db"
    stored = record(SQLiteSink(path), **ACTION)
    assert SQLiteSink(path).get(stored.event_id) == AuditEvent(
        stored.event_id, stored.occurred_at, **ACTION
    )
    with closing(sqlite3.connect(path)) as db:
        payload = db.execute("SELECT payload FROM audit_events").fetchone()[0]
    assert "private-password" not in payload
    assert "private-token" not in payload


@pytest.mark.parametrize("field", [*ACTION, "request_id"])
def test_invalid_fields_are_rejected_before_append(field):
    class UnexpectedSink:
        def append(self, event):
            pytest.fail("invalid event reached sink")

    invalid_values = ["", " \t", 42]
    if field in ACTION:
        with pytest.raises(TypeError, match=field):
            record(UnexpectedSink(), **{k: v for k, v in ACTION.items() if k != field})
        invalid_values.append(None)
    for invalid in invalid_values:
        with pytest.raises(ValueError, match=field):
            record(UnexpectedSink(), **{**ACTION, field: invalid})


def test_invalid_details_are_not_coerced():
    circular = {}
    circular["self"] = circular
    for value in ([], {1: True}, {"x": [object()]}, {"x": float("nan")}, circular):
        with pytest.raises(ValueError):
            record(MemorySink(), **ACTION, metadata=value)


@pytest.mark.parametrize("storage", ["memory", "sqlite"])
def test_snapshots_and_duplicate_protection(storage, tmp_path):
    path = tmp_path / "작업 이력.db"
    sink = SQLiteSink(path) if storage == "sqlite" else MemorySink()
    assert sink.get("missing") is None
    metadata = {"source": ["관리 화면", {"count": 2, "active": True}]}
    event = record(
        sink,
        **ACTION,
        request_id="req-1",
        metadata=metadata,
        before={"status": None},
        after={"status": "approved"},
    )
    metadata["source"].clear()
    assert event.metadata == {"source": ["관리 화면", {"count": 2, "active": True}]}
    assert "관리 화면" not in repr(event)
    assert event.request_id == "req-1"
    assert event.before == {"status": None}
    assert event.after == {"status": "approved"}
    if storage == "sqlite":
        sink = SQLiteSink(path)
    saved = sink.get(event.event_id)
    assert saved == event
    event.after.clear()
    with pytest.raises(sqlite3.IntegrityError if storage == "sqlite" else ValueError):
        sink.append(event)
    assert sink.get(event.event_id) == saved
    saved.metadata.clear()
    assert sink.get(event.event_id).metadata == event.metadata


def test_append_only_sink_and_failure_propagation():
    class HostSink:
        event = None

        def append(self, event):
            if self.event is not None:
                raise OSError("storage offline")
            self.event = event

    sink = HostSink()
    event = record(sink, **ACTION, metadata={})
    assert sink.event == event
    assert event.metadata == {}
    with pytest.raises(OSError, match="storage offline"):
        record(sink, **ACTION)


def test_sqlite_requires_persistent_storage_and_surfaces_errors(tmp_path):
    for path in ("", ":memory:"):
        with pytest.raises(ValueError):
            SQLiteSink(path)
    path = tmp_path / "audit.db"
    sink = SQLiteSink(path)
    path.unlink()
    path.mkdir()
    with pytest.raises(sqlite3.OperationalError):
        record(sink, **ACTION)


def test_sqlite_rejects_surrogate_keys_before_they_can_collide(tmp_path):
    path = tmp_path / "audit.db"
    sink = SQLiteSink(path)
    keys = {"\ud83d\ude00": "before", "\U0001f600": "after"}
    with pytest.raises(ValueError, match="UTF-8"):
        record(sink, **ACTION, metadata=keys)
    with pytest.raises(ValueError, match="UTF-8"):
        record(sink, **ACTION, after={"items": ["\ud800"]})

    event = record(sink, **ACTION, metadata={"😀": "after"})
    assert SQLiteSink(path).get(event.event_id) == event
    with closing(sqlite3.connect(path)) as db:
        assert db.execute("SELECT count(*) FROM audit_events").fetchone() == (1,)
