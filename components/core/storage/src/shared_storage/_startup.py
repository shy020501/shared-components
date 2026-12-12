"""Start and join the native file owner without a Python Thread.start handshake."""

import _thread
import os
import sys
import threading
import time
from collections import deque
from collections.abc import Callable, Generator
from functools import partial
from itertools import starmap
from typing import Any

_start_joinable = getattr(_thread, "start_joinable_thread", None)
_set_sentinel = getattr(_thread, "_set_sentinel", None)


def available() -> bool:
    return callable(_start_joinable) or callable(_set_sentinel)


def _guarded_entry(job: Generator[None, None, None]) -> Callable[[], None]:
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

    def is_done(self) -> bool:
        return bool(self.acquired) or not self.lock.locked()

    def wait(self) -> None:
        # A hook can interrupt either native call as it returns. The receipts
        # let a retry release an acquired lock exactly once.
        if not self.acquired:
            self.acquired.extend(starmap(self.lock.acquire, ((),)))
        if not self.released:
            self.released.extend(starmap(self.lock.release, ((),)))


class _FailedLegacyExit:
    """Observe cleanup when the CPython thread-state sentinel could not be installed."""

    def __init__(self, receipt: deque[Any]) -> None:
        self.receipt = receipt
        self.directory: deque[int] = deque(maxlen=1)
        self.closed: deque[None] = deque(maxlen=1)
        self._terminated = False

    def pin(self) -> None:
        if sys.platform == "linux":
            # Pin this task's proc entry. Looking up a numeric TID repeatedly
            # could instead observe an unrelated thread after TID reuse.
            flags = os.O_DIRECTORY | getattr(os, "O_PATH", os.O_RDONLY)
            self.directory.extend(starmap(os.open, (("/proc/thread-self", flags),)))

    def is_done(self) -> bool:
        if self._terminated:
            return True
        if self.directory:
            try:
                os.stat("stat", dir_fd=self.directory[0])
            except (FileNotFoundError, ProcessLookupError):
                self._terminated = True
                return True
            except OSError:
                pass
            else:
                return False
        # In GIL-enabled CPython 3.10–3.12 this snapshot includes states
        # without a Python frame or active exception, including TLS cleanup.
        self._terminated = self.receipt[0] not in sys._current_exceptions()
        return self._terminated

    def wait(self) -> None:
        while not self.is_done():
            time.sleep(0.01)
        if self.directory and not self.closed:
            self.closed.extend(starmap(os.close, ((self.directory[0],),)))


class NativeOwner:
    """The launch entry holds no file work until the caller confirms its launch."""

    def __init__(self) -> None:
        self._receipt: deque[Any] = deque(maxlen=1)
        self._admitted = threading.Event()
        self._legacy_ready = threading.Event()
        self._exit: _ExitLock | _FailedLegacyExit | None = None
        self._failed_legacy_exit = (
            _FailedLegacyExit(self._receipt) if _start_joinable is None else None
        )
        self._pending: Callable[[], None] | None = None
        self._trace = threading.gettrace()
        self._profile = threading.getprofile()
        self.error: BaseException | None = None

    def start(self) -> None:
        launch, args = _launch_args(_guarded_entry(self._entry()))
        # Both the call and the publication of its return value stay in C.
        # The deque already has room. A trace/profile callback or SIGINT can
        # interrupt before creation or after the result is recorded.
        self._receipt.extend(starmap(launch, (args,)))

    def admit(self, work: Callable[[], None]) -> None:
        self._pending = work
        self._admitted.set()

    def cancel(self) -> None:
        self._pending = None
        self._admitted.set()

    def _entry(self) -> Generator[None, None, None]:
        attempted_exit_setup = False
        try:
            yield
            if _start_joinable is None:
                attempted_exit_setup = True
                self._prepare_legacy_exit()
            self._serve()
        except GeneratorExit:
            raise
        except BaseException as exc:
            self.error = exc
            if _start_joinable is None and not attempted_exit_setup:
                # A resume hook can reject entry before the first instruction.
                # Install the termination sentinel even on that early exit.
                try:
                    self._prepare_legacy_exit()
                except BaseException:
                    pass  # Preserve the launch failure. No file work was accepted.
            if self._failed_legacy_exit is not None and self._exit is None:
                try:
                    self._failed_legacy_exit.pin()
                except BaseException:
                    pass  # An unavailable proc entry leaves the CPython snapshot path.
                self._exit = self._failed_legacy_exit
        finally:
            self._legacy_ready.set()

    def _prepare_legacy_exit(self) -> None:
        lock = _set_sentinel()
        lock.acquire()
        self._exit = _ExitLock(lock)
        self._legacy_ready.set()

    def _serve(self) -> None:
        self._admitted.wait()
        work = self._pending
        self._pending = None
        if work is None:
            return
        if self._trace is not None:
            sys.settrace(self._trace)
        if self._profile is not None:
            sys.setprofile(self._profile)
        work()

    def is_done(self) -> bool:
        if _start_joinable is not None:
            return self._receipt[0].is_done()
        state = self._exit
        return state is not None and state.is_done()

    def join(self) -> None:
        if not self._receipt:
            return
        if _start_joinable is not None:
            self._receipt[0].join()
        else:
            self._legacy_ready.wait()
            state = self._exit
            if state is not None:
                state.wait()
