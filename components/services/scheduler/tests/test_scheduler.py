from datetime import datetime, timedelta, timezone
from threading import Event, Thread, current_thread
from zoneinfo import ZoneInfoNotFoundError

import pytest
from shared_scheduler import JobState, LocalScheduler, _scheduler

UTC = timezone.utc
NOW = datetime(2026, 1, 1, tzinfo=UTC)
TICK = timedelta(milliseconds=30)


def test_replace_and_cancel(monkeypatch):
    monkeypatch.setattr(_scheduler, "_now", lambda: NOW)
    scheduler = LocalScheduler(timezone="Asia/Seoul")
    try:
        scheduler.add("job", print, NOW.astimezone(timezone(timedelta(hours=9))))
        first = scheduler.get("job")
        assert first == JobState(NOW, 0, 0, 1)
        assert first.next_run.tzinfo is UTC
        scheduler.reschedule("job", timedelta(milliseconds=1))
        assert scheduler.get("job").next_run == NOW + timedelta(milliseconds=1)
        # Both day of month and weekday must match. Monday is 0.
        for day in ("mon", "0"):
            scheduler.reschedule("job", f"15 9 2 * {day}")
            assert scheduler.get("job").next_run == datetime(2026, 2, 2, 0, 15, tzinfo=UTC)
        assert first.next_run == NOW
        scheduler.cancel("job")
        assert scheduler.get("job") is None
        with pytest.raises(KeyError):
            scheduler.reschedule("job", NOW)
        with pytest.raises(KeyError):
            scheduler.cancel("job")
    finally:
        scheduler.shutdown()


def test_invalid_inputs_preserve_registration():
    async def coroutine():
        pass

    with pytest.raises(ZoneInfoNotFoundError):
        LocalScheduler(timezone="No/SuchZone")
    with pytest.raises(ValueError):
        LocalScheduler(max_workers=0)
    scheduler = LocalScheduler()
    try:
        with pytest.raises(TypeError):
            scheduler.add("async", coroutine, NOW)
        with pytest.raises(ValueError):
            scheduler.add("bad", print, NOW, max_instances=True)
        with pytest.raises(ValueError):
            scheduler.add(" ", print, NOW)
        scheduler.add("job", print, NOW)
        with pytest.raises(ValueError):
            scheduler.add("job", print, TICK)
        for invalid in (
            datetime(2026, 1, 1),
            timedelta(microseconds=999),
            timedelta.max,
            "* * * * * *",
            "0 0 * * 7",
            "60 * * * *",
            "0 0 * * mon-fri/2",
        ):
            with pytest.raises(ValueError):
                scheduler.reschedule("job", invalid)
        with pytest.raises(TypeError):
            scheduler.reschedule("job", 1)
        assert scheduler.get("job") == JobState(NOW, 0, 0, 1)
    finally:
        scheduler.shutdown()
    assert scheduler.get("job") is None


@pytest.mark.parametrize(
    ("start", "cron", "first", "following"),
    [
        (
            datetime(2026, 3, 8, tzinfo=UTC),
            "30 2 * * *",
            datetime(2026, 3, 8, 7, 30, tzinfo=UTC),
            datetime(2026, 3, 9, 6, 30, tzinfo=UTC),
        ),
        (
            datetime(2026, 11, 1, tzinfo=UTC),
            "30 1 * * *",
            datetime(2026, 11, 1, 5, 30, tzinfo=UTC),
            datetime(2026, 11, 1, 6, 30, tzinfo=UTC),
        ),
    ],
)
def test_new_york_dst(monkeypatch, start, cron, first, following):
    now = start
    monkeypatch.setattr(_scheduler, "_now", lambda: now)
    scheduler = LocalScheduler(timezone="America/New_York")
    fired = Event()
    try:
        scheduler.add("cron", fired.set, cron)
        assert scheduler.get("cron").next_run == first
        now = first
        scheduler.start()
        assert fired.wait(3)
        assert scheduler.get("cron").next_run == following
    finally:
        scheduler.shutdown()


def test_late_start_coalesces_and_preserves_interval_origin(monkeypatch):
    now = NOW
    monkeypatch.setattr(_scheduler, "_now", lambda: now)
    scheduler = LocalScheduler(max_workers=1)
    calls = []
    drained = Event()
    try:
        scheduler.add("interval", lambda: calls.append("tick"), TICK, max_instances=5)
        scheduler.add("cron", lambda: calls.append("cron"), "* * * * *")
        scheduler.add("once", lambda: calls.append("once"), NOW)
        now += timedelta(minutes=4, milliseconds=10)
        scheduler.add("barrier", drained.set, now)
        scheduler.start()
        assert drained.wait(3)
        assert sorted(calls) == ["cron", "once", "tick"]
        assert scheduler.get("once") is None
        assert scheduler.get("interval").next_run == NOW + timedelta(minutes=4) + TICK
        assert scheduler.get("cron").next_run == NOW + timedelta(minutes=5)
    finally:
        scheduler.shutdown()


@pytest.mark.parametrize("limit", [1, 2])
def test_overlap_limit_and_cancel(limit):
    scheduler = LocalScheduler()
    release = Event()
    reached = Event()
    calls = []

    def hold():
        calls.append(current_thread())
        if len(calls) == limit:
            reached.set()
        release.wait(5)

    try:
        scheduler.start()
        scheduler.start()
        if limit == 1:
            scheduler.add("job", hold, TICK)
        else:
            scheduler.add("job", hold, TICK, max_instances=limit)
        assert reached.wait(3)
        next_run = scheduler.get("job").next_run
        probe = Event()
        scheduler.add("probe", probe.set, next_run + TICK)
        assert probe.wait(3)
        state = scheduler.get("job")
        assert state.next_run > next_run
        assert state.running == len(calls) == limit
        assert state.pending == 0
        scheduler.cancel("job")
        assert scheduler.get("job") == JobState(None, limit, 0, limit)
        with pytest.raises(KeyError):
            scheduler.reschedule("job", TICK)
        with pytest.raises(ValueError):
            scheduler.add("job", print, NOW)
    finally:
        release.set()
        scheduler.shutdown()
    assert scheduler.get("job") is None
    assert all(not worker.is_alive() for worker in calls)


def test_failure_is_logged_and_next_call_runs(caplog):
    scheduler = LocalScheduler()
    retried = Event()
    calls = 0

    def callback():
        nonlocal calls
        calls += 1
        if calls == 1:
            raise ValueError("first run")
        try:
            scheduler.shutdown()
        except RuntimeError:
            retried.set()

    try:
        scheduler.add("retry", callback, TICK)
        scheduler.start()
        assert retried.wait(3)
    finally:
        scheduler.shutdown()
    assert "first run" in caplog.text


def test_replace_and_cancel_queued_calls_before_reusing_id():
    scheduler = LocalScheduler(max_workers=1)
    release, started, drained, stale = Event(), Event(), Event(), Event()

    def hold():
        started.set()
        release.wait(5)

    try:
        scheduler.add("active", hold, datetime.now(UTC))
        scheduler.add("change", stale.set, datetime.now(UTC))
        scheduler.add("cancel", stale.set, datetime.now(UTC))
        scheduler.start()
        assert started.wait(3)
        assert scheduler.get("change").pending == scheduler.get("cancel").pending == 1
        scheduler.reschedule("change", timedelta(days=1))
        scheduler.cancel("cancel")
        scheduler.add("cancel", drained.set, datetime.now(UTC))
        release.set()
        assert drained.wait(3)
        assert not stale.is_set()
    finally:
        release.set()
        scheduler.shutdown()


def test_shutdown_blocks_pending_and_joins_active():
    scheduler = LocalScheduler(max_workers=1)
    release, started, unwanted = Event(), Event(), Event()
    workers = []

    def hold():
        workers.append(current_thread())
        started.set()
        release.wait(5)

    try:
        scheduler.add("active", hold, datetime.now(UTC))
        scheduler.add("waiting", unwanted.set, datetime.now(UTC))
        scheduler.start()
        assert started.wait(3)
        assert scheduler.get("active") == JobState(None, 1, 0, 1)
        assert scheduler.get("waiting") == JobState(None, 0, 1, 1)
        scheduler.shutdown(wait=False)
        assert scheduler.get("waiting") is None
        assert scheduler.get("active").running == 1
        with pytest.raises(RuntimeError):
            scheduler.start()
        with pytest.raises(RuntimeError):
            scheduler.add("new", print, datetime.now(UTC))
        with pytest.raises(RuntimeError):
            scheduler.cancel("active")
        with pytest.raises(RuntimeError):
            scheduler.reschedule("active", TICK)
    finally:
        release.set()
        scheduler.shutdown()
    assert not unwanted.is_set()
    assert scheduler.get("active") is None
    assert not workers[0].is_alive()


@pytest.mark.parametrize("busy_worker", [False, True])
def test_worker_start_failure_closes_scheduler(monkeypatch, caplog, busy_worker):
    scheduler = LocalScheduler(max_workers=2)
    started, release, unexpected = Event(), Event(), Event()

    def hold():
        started.set()
        release.wait(5)

    start = Thread.start

    def fail_worker(thread):
        if current_thread() is scheduler._thread:
            raise RuntimeError("cannot start worker")
        start(thread)

    try:
        scheduler.start()
        if busy_worker:
            scheduler.add("active", hold, datetime.now(UTC))
            assert started.wait(3)
        scheduler.add("future", unexpected.set, timedelta(days=1))
        with monkeypatch.context() as patch:
            patch.setattr(Thread, "start", fail_worker)
            scheduler.add("due", unexpected.set, datetime.now(UTC))
            scheduler._thread.join(3)
        assert scheduler.get("due") is None
        assert scheduler.get("future") is None
        if busy_worker:
            assert scheduler.get("active") == JobState(None, 1, 0, 1)
        with pytest.raises(RuntimeError):
            scheduler.add("later", unexpected.set, datetime.now(UTC))
        with pytest.raises(RuntimeError):
            scheduler.start()
        assert "cannot start worker" in caplog.text
    finally:
        release.set()
        scheduler.shutdown()
    assert scheduler.get("active") is None
    assert not unexpected.is_set()
