"""Record a selected state change and read it back after reopening the file."""

from pathlib import Path
from tempfile import TemporaryDirectory

from shared_audit_trail import AuditEvent, MemorySink, Sink, SQLiteSink, record


def record_approval(sink: Sink) -> AuditEvent:
    return record(
        sink,
        actor="user:7",
        action="approve",
        resource="order:42",
        outcome="success",
        request_id="req-1",
        metadata={"source": "admin"},
        before={"status": "pending"},
        after={"status": "approved"},
    )


def main() -> None:
    memory = MemorySink()
    event = record_approval(memory)
    if memory.get(event.event_id) != event:
        raise RuntimeError("memory event mismatch")

    with TemporaryDirectory() as directory:
        path = Path(directory) / "audit.db"
        saved = record_approval(SQLiteSink(path))
        if saved.event_id == event.event_id or SQLiteSink(path).get(saved.event_id) != saved:
            raise RuntimeError("SQLite event mismatch")
    print("Audit Trail OK")


if __name__ == "__main__":
    main()
