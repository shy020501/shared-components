"""Schedule two local Python jobs and audit only actual process runs."""

import sys
from concurrent.futures import Future
from datetime import datetime, timedelta, timezone

from shared_audit_trail import MemorySink, record
from shared_cache_manager import MemoryCache
from shared_process_runner import run
from shared_scheduler import LocalScheduler

JOBS = {"sum": "print(20 + 22)", "invalid": "raise SystemExit(7)"}


def main() -> None:
    cache = MemoryCache[bytes](max_items=2)
    sink = MemorySink()
    runs = []
    event_ids = []

    def execute(job: str) -> bytes | None:
        hit = cache.get(job)
        if hit is not None:
            return hit.value

        result = run([sys.executable, "-I", "-c", JOBS[job]], timeout=5)
        runs.append((job, result.returncode))
        success = result.returncode == 0
        event = record(
            sink,
            actor="scheduler",
            action="run",
            resource=job,
            outcome="success" if success else "failure",
        )
        event_ids.append(event.event_id)
        if not success:
            return None
        value = result.stdout.strip()
        cache.set(job, value)
        return value

    # The scheduler logs callback errors. Forward them to the waiting host as well.
    completed = Future()

    def scheduled() -> None:
        try:
            completed.set_result((execute("sum"), execute("sum"), execute("invalid")))
        except Exception as exc:
            completed.set_exception(exc)

    scheduler = LocalScheduler()
    try:
        when = datetime.now(timezone.utc) + timedelta(milliseconds=50)
        scheduler.add("batch", scheduled, when)
        scheduler.start()
        results = completed.result(timeout=15)
    finally:
        scheduler.shutdown()

    if results != (b"42", b"42", None) or runs != [("sum", 0), ("invalid", 7)]:
        raise RuntimeError("Unexpected output or process count")
    if cache.get("invalid") is not None:
        raise RuntimeError("Failed job was cached")

    expected = [("scheduler", "run", "sum", "success"), ("scheduler", "run", "invalid", "failure")]
    for event_id, fields in zip(event_ids, expected, strict=True):
        event = sink.get(event_id)
        if event is None or (event.actor, event.action, event.resource, event.outcome) != fields:
            raise RuntimeError("Unexpected audit history")
        print(event.actor, event.action, event.resource, event.outcome)


if __name__ == "__main__":
    main()
