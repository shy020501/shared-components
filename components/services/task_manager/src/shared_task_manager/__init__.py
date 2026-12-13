"""In-memory jobs owned by one asyncio event loop."""

from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable
from copy import deepcopy
from dataclasses import dataclass, field, replace
from typing import Literal
from uuid import uuid4

__all__ = ["LocalTaskManager", "Snapshot"]

_Factory = Callable[[Callable[[int], None]], Awaitable[object]]
_Status = Literal["queued", "running", "succeeded", "failed", "cancelled"]


@dataclass(frozen=True, slots=True)
class Snapshot:
    """Point-in-time view. A cancellation request does not imply cancellation."""

    id: str
    status: _Status
    progress: int = 0
    result: object = field(default=None, repr=False)
    error_code: Literal["task_failed"] | None = None
    cancel_requested: bool = False


class LocalTaskManager:
    """Submit from one running event loop and await close before stopping it."""

    def __init__(self, max_concurrency: int) -> None:
        if type(max_concurrency) is not int or max_concurrency < 1:
            raise ValueError("max_concurrency must be a positive integer")
        self._slots = asyncio.Semaphore(max_concurrency)
        self._loop: asyncio.AbstractEventLoop | None = None
        self._closed = False
        self._drained = asyncio.Event()
        self._snapshots: dict[str, Snapshot] = {}
        self._factories: dict[str, _Factory] = {}
        self._tasks: dict[str, asyncio.Task[object]] = {}

    def _check_loop(self) -> None:
        loop = asyncio.get_running_loop()
        if self._loop is None:
            self._loop = loop
        elif self._loop is not loop:
            raise RuntimeError("use the manager on its original event loop")

    def _check_open(self) -> None:
        self._check_loop()
        if self._closed:
            raise RuntimeError("manager is closed")

    def submit(self, factory: _Factory) -> str:
        """Schedule a fresh invocation and return its ID before calling the factory."""
        self._check_open()
        if not callable(factory):
            raise TypeError("factory must be callable")
        task_id = uuid4().hex
        runner = self._run(task_id, factory)
        try:
            task = asyncio.create_task(runner)
        except BaseException:
            runner.close()
            raise
        self._snapshots[task_id] = Snapshot(task_id, "queued")
        self._factories[task_id] = factory
        self._tasks[task_id] = task
        task.add_done_callback(lambda _: self._finish(task_id))
        return task_id

    def get(self, id: str) -> Snapshot:
        """Return a detached result so that later reads cannot be modified."""
        self._check_loop()
        snapshot = self._snapshot(id)
        return replace(snapshot, result=deepcopy(snapshot.result))

    def cancel(self, id: str) -> bool:
        """Return True only for the first accepted request."""
        self._check_loop()
        snapshot = self._snapshot(id)
        if snapshot.cancel_requested or snapshot.status not in ("queued", "running"):
            return False
        status = "cancelled" if snapshot.status == "queued" else "running"
        self._snapshots[id] = replace(snapshot, status=status, cancel_requested=True)
        self._tasks[id].cancel()
        return True

    def retry(self, id: str) -> str:
        """Reuse only the factory, leaving the previous attempt intact."""
        self._check_open()
        if self._snapshot(id).status not in ("failed", "cancelled"):
            raise ValueError("only failed or cancelled jobs can be retried")
        return self.submit(self._factories[id])

    def forget(self, task_id: str) -> bool:
        """Drop a retired attempt. Return False until its done callback finishes."""
        self._check_loop()
        if task_id in self._tasks:
            return False
        # Make the ID unknown before releasing anything that can reenter us.
        del self._snapshots[task_id]
        self._factories.pop(task_id, None)
        return True

    async def close(self) -> None:
        """Stop admission and wait for cooperative cleanup, even on repeated calls."""
        self._check_loop()
        if asyncio.current_task() in self._tasks.values():
            raise RuntimeError("a managed job cannot await its own shutdown")
        self._closed = True
        for task_id in self._tasks:
            self.cancel(task_id)
        # Active jobs release their factory when they settle, even if this
        # close waiter is cancelled. Only retired retry factories remain here.
        for task_id in self._factories.keys() - self._tasks.keys():
            self._factories.pop(task_id, None)
        if self._tasks:
            # Waiting on the callbacks keeps neither forgotten results nor
            # exception tracebacks alive while other jobs are cleaning up.
            await self._drained.wait()

    def _finish(self, task_id: str) -> None:
        self._snapshot(task_id)
        del self._tasks[task_id]
        if self._closed and not self._tasks:
            self._drained.set()

    def _report(self, task_id: str, value: int) -> None:
        self._check_loop()
        snapshot = self._snapshot(task_id) if task_id in self._tasks else None
        if snapshot is None or snapshot.status != "running":
            raise RuntimeError("job is no longer running")
        if type(value) is not int or not snapshot.progress <= value <= 100:
            raise ValueError("progress must be a non-decreasing integer in 0..100")
        self._snapshots[task_id] = replace(snapshot, progress=value)

    async def _run(self, task_id: str, factory: _Factory) -> object:
        # Eager task factories may enter the coroutine before submit stores the ID.
        if task_id not in self._tasks:
            await asyncio.sleep(0)
        async with self._slots:
            self._snapshots[task_id] = Snapshot(task_id, "running")
            result = await factory(lambda value: self._report(task_id, value))
            return deepcopy(result)

    def _snapshot(self, task_id: str) -> Snapshot:
        # A consumer can wake before the done callback. Settle once from the
        # actual Task outcome: a self-cancelled coroutine can still return a value.
        snapshot = self._snapshots[task_id]
        task = self._tasks.get(task_id)
        if task is None or not task.done():
            return snapshot

        if snapshot.status in ("queued", "running"):
            if task.cancelled():
                snapshot = replace(snapshot, status="cancelled")
            elif task.exception() is not None:
                snapshot = replace(snapshot, status="failed", error_code="task_failed")
            else:
                snapshot = replace(snapshot, status="succeeded", progress=100, result=task.result())
            self._snapshots[task_id] = snapshot
        # Releasing the last reference can synchronously call back into get().
        if self._closed or snapshot.status == "succeeded":
            self._factories.pop(task_id, None)
        return snapshot
