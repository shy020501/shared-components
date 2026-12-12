"""Start a managed Thread where Python does not deliver process signals."""

import _thread
import threading
from collections import deque
from collections.abc import Callable, Generator
from functools import partial
from itertools import starmap
from typing import Any

_start_joinable = getattr(_thread, "start_joinable_thread", None)
_set_sentinel = getattr(_thread, "_set_sentinel", None)


def available() -> bool:
    return callable(_start_joinable) or callable(_set_sentinel)


def guarded_entry(job: Generator[None, None, None]) -> Callable[[], None]:
    # Arm the job's exception handlers before giving the callback to a thread.
    # The C iterator resumes the guarded body even when a Python monitoring
    # hook prevents the thread from executing its first instruction there.
    next(job)
    return partial(deque(maxlen=0).extend, job)


def _launch_args(entry: Callable[[], None]) -> tuple[Callable[..., Any], tuple]:
    if _start_joinable is not None:
        return _start_joinable, (entry,)
    return _thread.start_new_thread, (entry, ())


class _ExitLock:
    """Wait for a CPython 3.10–3.12 thread-state sentinel without losing it to SIGINT."""

    def __init__(self, lock: _thread.LockType) -> None:
        self.lock = lock
        self.acquired: deque[bool] = deque(maxlen=1)
        self.released: deque[None] = deque(maxlen=1)

    def wait(self) -> None:
        # A hook can interrupt either native call as it returns. The receipts
        # let a retry release an acquired lock exactly once.
        if not self.acquired:
            self.acquired.extend(starmap(self.lock.acquire, ((),)))
        if not self.released:
            self.released.extend(starmap(self.lock.release, ((),)))


class Startup:
    """The launch entry holds no file work until the caller confirms its launch."""

    def __init__(self) -> None:
        self._receipt: deque[Any] = deque(maxlen=1)
        self._admitted = threading.Event()
        self._finished = threading.Event()
        self._exit: _ExitLock | None = None
        self._pending: threading.Thread | None = None
        self.error: BaseException | None = None
        self.started = False

    def start(self) -> None:
        launch, args = _launch_args(guarded_entry(self._coordinate()))
        # Both the call and the publication of its return value stay in C.
        # The deque already has room. A trace/profile callback or SIGINT can
        # interrupt before creation or after the result is recorded.
        self._receipt.extend(starmap(launch, (args,)))

    def admit(self, worker: threading.Thread) -> None:
        self._pending = worker
        self._admitted.set()

    def cancel(self) -> None:
        self._pending = None
        self._admitted.set()

    def _coordinate(self) -> Generator[None, None, None]:
        try:
            yield
            self._serve()
        except GeneratorExit:
            raise
        except BaseException as exc:
            self.error = exc
        finally:
            self._finished.set()

    def _serve(self) -> None:
        if _start_joinable is None:
            lock = _set_sentinel()
            lock.acquire()
            self._exit = _ExitLock(lock)
        self._admitted.wait()
        worker = self._pending
        self._pending = None
        if worker is not None:
            worker.start()
            self.started = True

    def join(self) -> None:
        if not self._receipt:
            return
        if _start_joinable is not None:
            self._receipt[0].join()
        else:
            self._finished.wait()
            if self._exit is not None:
                self._exit.wait()


class OwnerExit:
    """Join the file owner after Startup has confirmed Thread.start()."""

    def __init__(self, worker: threading.Thread) -> None:
        self._worker = worker
        self._exit: _ExitLock | None = None

    def join(self) -> None:
        if _start_joinable is None:
            # Some older Thread.join implementations can mark a live thread
            # stopped if interrupted. Wait for its thread-state sentinel
            # first, then let Thread.join finish its own bookkeeping.
            if self._exit is None:
                lock = getattr(self._worker, "_tstate_lock", None)
                if lock is not None:
                    self._exit = _ExitLock(lock)
            if self._exit is not None:
                self._exit.wait()
        self._worker.join()
