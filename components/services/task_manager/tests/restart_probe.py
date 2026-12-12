"""Run twice, passing the first process's stdout to the second process."""

import asyncio

from shared_task_manager import LocalTaskManager


async def main(previous):
    manager = LocalTaskManager(1)
    try:
        if previous:
            try:
                manager.get(previous)
            except KeyError:
                print("missing")
                return
            raise AssertionError("old job survived restart")

        finished = asyncio.Event()

        async def job(report):
            finished.set()
            return 42

        key = manager.submit(job)
        await asyncio.wait_for(finished.wait(), timeout=5)
        assert manager.get(key).result == 42
        print(key)
    finally:
        await manager.close()


if __name__ == "__main__":
    asyncio.run(main(input().strip()))
