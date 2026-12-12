"""Inspect a local result, then release the record after shutdown."""

import asyncio
from collections.abc import Callable

from shared_task_manager import LocalTaskManager


async def main() -> None:
    manager = LocalTaskManager(max_concurrency=1)
    halfway = asyncio.Event()
    resume = asyncio.Event()
    finished = asyncio.Event()

    async def calculate(report: Callable[[int], None]) -> int:
        report(50)
        halfway.set()
        await resume.wait()
        finished.set()
        return 6 * 7

    try:
        key = manager.submit(calculate)
        await asyncio.wait_for(halfway.wait(), timeout=5)
        running = manager.get(key)
        print(running.status, running.progress)
        resume.set()
        await asyncio.wait_for(finished.wait(), timeout=5)
        done = manager.get(key)
        if done.status != "succeeded" or done.result != 42:
            raise RuntimeError("unexpected outcome")
        print(done.status, done.progress, done.result)
    finally:
        await manager.close()
    if manager.get(key) != done or not manager.forget(key):
        raise RuntimeError("expected a retained, completed job")
    try:
        manager.get(key)
    except KeyError:
        return
    raise RuntimeError("forgotten job still visible")


if __name__ == "__main__":
    asyncio.run(main())
