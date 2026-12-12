"""Keep descriptor ownership outside the thread running Python signal handlers."""

import threading
from collections.abc import Callable
from concurrent.futures import Future
from queue import SimpleQueue
from typing import TypeVar

_T = TypeVar("_T")
_Action = Callable[[], None]


class Operation:
    """The caller alone can commit. A cancelled caller only releases the owner."""

    def __init__(self) -> None:
        self.direct = threading.current_thread() is not threading.main_thread()
        self.ready: SimpleQueue[_Action | None] = SimpleQueue()
        self.release = threading.Event()

    def checkpoint(self) -> None:
        if self.release.is_set():
            raise InterruptedError("Storage operation cancelled")

    def commit(self, action: _Action) -> None:
        if self.direct:
            action()
        else:
            self.ready.put(action)
            # Keep parent descriptors open until the caller has committed or cancelled.
            self.release.wait()


def run(work: Callable[[Operation], _T]) -> _T:
    """Run synchronously. Only calls on the main thread need a separate FD owner."""
    operation = Operation()
    if operation.direct:
        return work(operation)

    begin = threading.Event()
    finished = threading.Event()
    outcome: Future[_T] = Future()

    def own_files() -> None:
        try:
            # No I/O until start() returned and the caller admitted this operation.
            begin.wait()
            operation.checkpoint()
            outcome.set_result(work(operation))
        except BaseException as exc:
            outcome.set_exception(exc)
        finally:
            operation.ready.put(None)
            finished.set()

    owner = threading.Thread(target=own_files, name="shared-storage-io")
    try:
        owner.start()
        begin.set()
        action = operation.ready.get()
        if action is not None:
            action()
        operation.release.set()
        # Wait for cleanup separately: interruption of Thread.join itself can
        # make a running thread look stopped on some Python versions.
        finished.wait()
        owner.join()
    except BaseException:
        operation.release.set()
        begin.set()
        if owner.ident is None and owner in threading.enumerate():
            # start() was interrupted during registration. OS thread creation
            # itself may have failed; an unstarted owner cannot have opened FDs.
            finished.wait(timeout=1)
        if owner.ident is not None:
            finished.wait()
            owner.join()
        raise
    return outcome.result()
