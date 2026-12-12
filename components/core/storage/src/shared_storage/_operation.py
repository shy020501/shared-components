"""Keep descriptor ownership outside the thread running Python signal handlers."""

import sys
import threading
import weakref
from collections.abc import Callable
from concurrent.futures import Future
from queue import SimpleQueue
from typing import TypeVar

_T = TypeVar("_T")
_Action = Callable[[], None]


class _Owner(threading.Thread):
    """Distinguish interruption before native start from delayed registration."""

    _entry: weakref.ReferenceType[_Action] | None = None

    @property
    def _bootstrap(self) -> _Action:
        # CPython passes a fresh bound method to its native start primitive.
        # The new thread retains that argument through bootstrap, even before
        # it has an ident. Keep no strong reference to it on the calling side.
        entry = super()._bootstrap
        self._entry = weakref.ref(entry)
        return entry

    def drain(self, finished: threading.Event) -> None:
        registered = self in threading.enumerate()
        if self.ident is None and not registered:
            return  # start failed or was interrupted before registration
        if (self._entry is None or self._entry() is None) and self.ident is None:
            # KeyboardInterrupt bypasses Thread.start's Exception handler.
            # Nothing was launched, but this object is still registered. Let
            # Thread.start retire its own registration with admission cancelled.
            try:
                self.start()
            except (RuntimeError, OSError, MemoryError):
                # A failed native start removes its registration itself. Keep
                # the original interruption instead of masking it.
                return
        finished.wait()
        self.join()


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
    # The bootstrap hand-off relies on immediate release of unowned arguments.
    check_gil = getattr(sys, "_is_gil_enabled", None)
    if (
        sys.implementation.name != "cpython"
        or "t" in getattr(sys, "abiflags", "")
        or (sys.version_info >= (3, 13) and (not callable(check_gil) or not check_gil()))
        or not callable(getattr(threading.Thread, "_bootstrap", None))
    ):
        raise NotImplementedError("Storage on the main thread requires GIL-enabled CPython")


def run(work: Callable[[Operation], _T]) -> _T:
    """Run synchronously. Only calls on the main thread need a separate FD owner."""
    operation = Operation()
    if operation.direct:
        return work(operation)

    _check_thread_support()

    begin = threading.Event()
    finished = threading.Event()
    outcome: Future[_T] | None = Future()

    def own_files() -> None:
        assert outcome is not None
        try:
            # No I/O until start() returned and the caller admitted this operation.
            begin.wait()
            if not operation.release.is_set():
                outcome.set_result(work(operation))
        except BaseException as exc:
            outcome.set_exception(exc)
        finally:
            operation.ready.put(None)
            finished.set()

    owner = _Owner(target=own_files, name="shared-storage-io")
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
        owner.drain(finished)
        raise
    else:
        return outcome.result()
    finally:
        # Future -> exception -> traceback -> worker frame -> Future would
        # otherwise retain the input and last chunk until cyclic collection.
        outcome = None
