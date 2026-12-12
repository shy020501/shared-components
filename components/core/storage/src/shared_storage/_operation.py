"""Keep descriptor ownership outside the thread running Python signal handlers."""

import sys
import threading
from collections.abc import Callable, Generator
from concurrent.futures import Future
from queue import SimpleQueue
from typing import TypeVar

from ._startup import OwnerExit, Startup, available, guarded_entry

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


def _check_thread_support() -> None:
    # The startup receipt uses CPython's C deque, iterator and thread primitives.
    check_gil = getattr(sys, "_is_gil_enabled", None)
    if (
        sys.implementation.name != "cpython"
        or "t" in getattr(sys, "abiflags", "")
        or (sys.version_info >= (3, 13) and (not callable(check_gil) or not check_gil()))
        or not available()
    ):
        raise NotImplementedError("Storage on the main thread requires GIL-enabled CPython")


def run(work: Callable[[Operation], _T]) -> _T:
    """Run synchronously. Only calls on the main thread need a separate FD owner."""
    operation = Operation()
    if operation.direct:
        return work(operation)

    _check_thread_support()

    admission: SimpleQueue[Callable[[Operation], _T] | None] = SimpleQueue()
    outcome: Future[_T] | None = Future()

    def own_files() -> Generator[None, None, None]:
        try:
            yield
            assert outcome is not None
            # No I/O until start() returned and the caller admitted this operation.
            task = admission.get()
            if task is not None and not operation.release.is_set():
                outcome.set_result(task(operation))
        except BaseException as exc:
            if outcome is not None:
                outcome.set_exception(exc)
        finally:
            operation.ready.put(None)

    startup = Startup()
    owner = threading.Thread(
        target=guarded_entry(own_files()), name="shared-storage-io", daemon=False
    )
    owner_exit = OwnerExit(owner)
    try:
        startup.start()
        startup.admit(owner)
        startup.join()
        if startup.error is not None:
            raise startup.error
        if not startup.started:
            raise RuntimeError("Storage file owner was not started")
        admission.put(work)
        action = operation.ready.get()
        if action is not None:
            action()
        operation.release.set()
        owner_exit.join()
    except BaseException:
        while True:
            try:
                operation.release.set()
                admission.put(None)
                startup.cancel()
                startup.join()
                if startup.started:
                    owner_exit.join()
                break
            except KeyboardInterrupt:
                # Finish draining before forwarding the caller's first exception.
                continue
        raise
    else:
        return outcome.result()
    finally:
        # Future -> exception -> traceback -> worker frame -> Future would
        # otherwise retain the input and last chunk until cyclic collection.
        outcome = None
        startup.error = None
