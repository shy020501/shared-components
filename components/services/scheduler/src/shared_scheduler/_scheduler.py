from __future__ import annotations

import logging
import re
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from inspect import iscoroutinefunction
from threading import Condition, Thread, local
from zoneinfo import ZoneInfo

from apscheduler.triggers.base import BaseTrigger
from apscheduler.triggers.cron import CronTrigger
from apscheduler.triggers.date import DateTrigger
from apscheduler.triggers.interval import IntervalTrigger

_UTC = timezone.utc
_Schedule = datetime | timedelta | str
_log = logging.getLogger(__name__)


def _now() -> datetime:
    return datetime.now(_UTC)


def _positive(value: int, name: str) -> None:
    if type(value) is not int or value < 1:
        raise ValueError(f"{name} must be a positive integer")


def _schedule(schedule: _Schedule, zone: ZoneInfo) -> tuple[BaseTrigger, datetime]:
    now = _now()
    trigger: BaseTrigger
    if isinstance(schedule, datetime):
        if schedule.utcoffset() is None:
            raise ValueError("expected a timezone-aware datetime")
        trigger = DateTrigger(schedule.astimezone(_UTC), timezone=_UTC)
    elif isinstance(schedule, timedelta):
        if not timedelta(milliseconds=1) <= schedule <= datetime.max.replace(tzinfo=_UTC) - now:
            raise ValueError("expected an interval of at least 1 ms within datetime range")
        trigger = IntervalTrigger(
            seconds=schedule.total_seconds(), start_date=now + schedule, timezone=_UTC
        )
    elif isinstance(schedule, str):
        # APScheduler 3.x matches some named expressions by prefix only.
        for field in schedule.split():
            for part in field.split(","):
                if not re.fullmatch(r"[0-9*/-]+|[a-zA-Z]{3}(-[a-zA-Z]{3})?", part):
                    raise ValueError(f"unsupported cron field: {field}")
        trigger = CronTrigger.from_crontab(schedule, timezone=zone)
    else:
        raise TypeError("expected datetime, timedelta or cron string")
    first = trigger.get_next_fire_time(None, now)
    if first is None:
        raise ValueError("schedule has no occurrence")
    return trigger, first.astimezone(_UTC)


@dataclass(frozen=True)
class JobState:
    """Snapshot of one registration, with its next due instant in UTC."""

    next_run: datetime | None
    running: int
    pending: int
    max_instances: int


@dataclass
class _Job:
    callback: Callable[[], object]
    max_instances: int
    trigger: BaseTrigger | None
    next_run: datetime | None
    running: int = 0
    pending: int = 0


class LocalScheduler:
    """Register local jobs before or after start. Always shut down when finished."""

    def __init__(self, *, timezone: str = "UTC", max_workers: int = 4) -> None:
        _positive(max_workers, "max_workers")
        self._zone = ZoneInfo(timezone)
        self._jobs: dict[str, _Job] = {}
        self._changed = Condition()
        self._closed = False
        self._thread: Thread | None = None
        self._pool = ThreadPoolExecutor(max_workers=max_workers)
        self._worker = local()

    def _ensure_open(self) -> None:
        if self._closed:
            raise RuntimeError("scheduler is shut down")

    def add(
        self,
        job_id: str,
        callback: Callable[[], object],
        schedule: _Schedule,
        *,
        max_instances: int = 1,
    ) -> None:
        """Schedule an aware instant, a fixed interval or a five-field cron expression."""
        with self._changed:
            self._ensure_open()
            if not isinstance(job_id, str) or not job_id.strip() or job_id in self._jobs:
                raise ValueError("expected a unique non-blank job ID")
            if (
                not callable(callback)
                or iscoroutinefunction(callback)
                or iscoroutinefunction(callback.__call__)
            ):
                raise TypeError("expected a synchronous callback")
            _positive(max_instances, "max_instances")
            self._jobs[job_id] = _Job(callback, max_instances, *_schedule(schedule, self._zone))
            self._changed.notify()

    def get(self, job_id: str) -> JobState | None:
        with self._changed:
            job = self._jobs.get(job_id)
            if job is None:
                return None
            return JobState(job.next_run, job.running, job.pending, job.max_instances)

    def reschedule(self, job_id: str, schedule: _Schedule) -> None:
        """Replace future and pending runs, preserving active calls and their limit."""
        with self._changed:
            self._ensure_open()
            job = self._jobs[job_id]
            if job.trigger is None:
                raise KeyError(job_id)
            job.trigger, job.next_run = _schedule(schedule, self._zone)
            job.pending = 0
            self._changed.notify()

    def cancel(self, job_id: str) -> None:
        """Discard future and pending runs. Active calls retain the ID until they return."""
        with self._changed:
            self._ensure_open()
            self._cancel(job_id)
            self._changed.notify()

    def _cancel(self, job_id: str) -> None:
        job = self._jobs[job_id]
        job.next_run = job.trigger = None
        job.pending = 0
        self._discard_idle(job_id, job)

    def _discard_idle(self, job_id: str, job: _Job) -> None:
        if job.next_run is None and not job.pending and not job.running:
            del self._jobs[job_id]

    def start(self) -> None:
        """Start once. Repeated calls while running have no effect."""
        with self._changed:
            self._ensure_open()
            if self._thread is None:
                thread = Thread(target=self._loop, name="shared-scheduler", daemon=True)
                thread.start()
                self._thread = thread

    def shutdown(self, *, wait: bool = True) -> None:
        """Stop admission, discard pending calls and optionally join active callbacks."""
        if wait and getattr(self._worker, "active", False):
            raise RuntimeError("cannot wait for the calling job")
        with self._changed:
            self._close()
            self._changed.notify()
        if self._thread is not None:
            self._thread.join()
        self._pool.shutdown(wait=wait, cancel_futures=True)

    def _close(self) -> None:
        self._closed = True
        for job_id in list(self._jobs):
            self._cancel(job_id)

    def _loop(self) -> None:
        with self._changed:
            try:
                while not self._closed:
                    self._changed.wait(self._dispatch())
            except Exception as exc:
                # submit() can enqueue before worker creation fails. Invalidate
                # queued calls before releasing the lock shared with _run().
                self._close()
                failure = exc
            else:
                return
        self._pool.shutdown(wait=False, cancel_futures=True)
        _log.error("Scheduler stopped after dispatch failure", exc_info=failure)

    def _dispatch(self) -> float | None:
        now = _now()
        earliest = None
        for job_id, job in self._jobs.items():
            trigger = job.trigger
            if job.next_run is None or trigger is None:
                continue
            if job.next_run <= now:
                # Ask for the first future occurrence, collapsing all overdue ones.
                if isinstance(trigger, DateTrigger):
                    job.next_run = None
                else:
                    following = trigger.get_next_fire_time(None, now + timedelta.resolution)
                    job.next_run = following.astimezone(_UTC) if following else None
                if job.running + job.pending < job.max_instances:
                    job.pending += 1
                    self._pool.submit(self._run, job_id, trigger)
            if job.next_run is not None and (earliest is None or job.next_run < earliest):
                earliest = job.next_run
        if earliest is None:
            return None
        # Recheck wall time periodically even if the system clock jumps.
        return min(60.0, max(0.0, (earliest - _now()).total_seconds()))

    def _run(self, job_id: str, trigger: BaseTrigger) -> None:
        with self._changed:
            job = self._jobs.get(job_id)
            # A new trigger also invalidates queued calls on replacement or ID reuse.
            if job is None or job.trigger is not trigger:
                return
            job.pending -= 1
            job.running += 1
        self._worker.active = True
        try:
            job.callback()
        except Exception:
            _log.exception("Scheduled callback failed for %r", job_id)
        finally:
            self._worker.active = False
            with self._changed:
                job.running -= 1
                self._discard_idle(job_id, job)
