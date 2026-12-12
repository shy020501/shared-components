"""Keep descriptor ownership outside the thread running Python signal handlers."""

import sys
import threading
from collections.abc import Callable
from queue import Empty, SimpleQueue
from typing import TypeVar

from ._startup import NativeOwner, available

_T = TypeVar("_T")
_Action = Callable[[], None]


class Operation:
    """The caller alone can commit. A cancelled caller only releases the owner."""

    def __init__(self) -> None:
        self.direct = threading.get_ident() != threading.main_thread().ident
        self.ready: SimpleQueue[_Action | None] = SimpleQueue()
        self.release = threading.Event()
        self._publication = threading.Lock()
        self._action: _Action | None = None
        self._published = False

    def checkpoint(self) -> None:
        if self.release.is_set():
            raise InterruptedError("Storage operation cancelled")

    def commit(self, action: _Action) -> None:
        if self.direct:
            action()
        else:
            try:
                with self._publication:
                    self._action = action
                    self.ready.put(action)
                # Keep parent descriptors open while the caller can publish.
                self.release.wait()
            finally:
                with self._publication:
                    self._action = None
            if not self._published:
                raise InterruptedError("Storage publication did not complete")

    def publish(self, action: _Action) -> None:
        with self._publication:
            # The owner may have failed after sending the request.
            if self._action is action:
                action()
                self._published = True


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

    result: list[_T] = []

    def own_files() -> None:
        try:
            operation.checkpoint()
            result.append(work(operation))
        finally:
            operation.ready.put(None)

    owner = NativeOwner()
    try:
        owner.start()
        owner.admit(own_files)
        while True:
            try:
                action = operation.ready.get(timeout=0.05)
            except Empty:
                # A hook can end the owner before it sends a publication request.
                # Only observed termination ends this wait, regardless of duration.
                if owner.is_done():
                    break
            else:
                if action is not None:
                    operation.publish(action)
                break
        operation.release.set()
        owner.join()
        if owner.error is not None:
            raise owner.error
        if not result:
            raise RuntimeError("Storage file owner exited before completing the operation")
        return result[0]
    except BaseException:
        while True:
            try:
                operation.release.set()
                owner.cancel()
                owner.join()
                break
            except KeyboardInterrupt:
                # Finish draining before forwarding the caller's first exception.
                continue
        raise
    finally:
        # A rejected startup can leave the unclaimed closure in the owner.
        owner.cancel()
        owner.error = None
