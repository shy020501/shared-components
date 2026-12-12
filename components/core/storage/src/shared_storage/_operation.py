"""Own filesystem resources for one synchronous call."""

import os
from collections import defaultdict, deque
from collections.abc import Callable
from functools import partial
from itertools import chain, starmap
from typing import TypeVar

_T = TypeVar("_T")
_RECEIPT = 1
_CLEANUP_ATTEMPTS = 4


def missing(parent: int, name: str) -> bool:
    """An audit hook can raise FileNotFoundError even for an existing entry."""
    try:
        os.stat(name, dir_fd=parent, follow_symlinks=False)
    except FileNotFoundError:
        return True
    return False


class _Descriptor:
    def __init__(self) -> None:
        # Seed the table before open so the result fits without resizing.
        self.acquired: defaultdict[int, int] = defaultdict(None, {0: 0})
        self.closed: deque[None] = deque(maxlen=1)

    @property
    def number(self) -> int:
        number = self.acquired.get(_RECEIPT)
        if number is None:
            raise RuntimeError("Descriptor acquisition did not complete")
        return number

    def open(self, path: str, flags: int, mode: int, dir_fd: int | None) -> None:
        # defaultdict calls the native operation and records its result before
        # returning to Python. It also preserves exceptions from audit hooks.
        self.acquired.default_factory = partial(os.open, path, flags, mode, dir_fd=dir_fd)
        self.acquired.__getitem__(_RECEIPT)

    def close(self) -> None:
        if _RECEIPT in self.acquired and not self.closed:
            # The OS can release the number even when close reports an error.
            # Record dispatch and call native close in the same C iterator.
            close = starmap(os.close, ((self.number,),))
            self.closed.extend(chain((None,), close))


class _Temporary:
    def __init__(self, name: str, parent: int) -> None:
        self.descriptor = _Descriptor()
        self.name = name
        self.parent = parent
        self.removed: defaultdict[int, None] = defaultdict(None, {0: None})

    def replace(self, target: str) -> None:
        self.removed.default_factory = partial(
            os.replace, self.name, target, src_dir_fd=self.parent, dst_dir_fd=self.parent
        )
        self.removed.__getitem__(_RECEIPT)

    def unlink(self) -> None:
        if _RECEIPT in self.descriptor.acquired and _RECEIPT not in self.removed:
            self.removed.default_factory = partial(os.unlink, self.name, dir_fd=self.parent)
            try:
                self.removed.__getitem__(_RECEIPT)
            except FileNotFoundError:
                if not missing(self.parent, self.name):
                    raise
                self.removed[_RECEIPT] = None


class Operation:
    def __init__(self) -> None:
        self.pending: list[Callable[[], None]] = []
        self.cleanup_error: BaseException | None = None
        self.interruption: KeyboardInterrupt | None = None

    def open(
        self,
        path: str,
        flags: int,
        mode: int = 0o777,
        *,
        dir_fd: int | None = None,
    ) -> _Descriptor:
        descriptor = _Descriptor()
        self.pending.append(descriptor.close)
        descriptor.open(path, flags, mode, dir_fd)
        return descriptor

    def open_temporary(self, name: str, flags: int, parent: int) -> _Temporary:
        temporary = _Temporary(name, parent)
        self.pending.append(temporary.unlink)
        self.pending.append(temporary.descriptor.close)
        temporary.descriptor.open(name, flags, 0o600, parent)
        return temporary

    def clean(self) -> None:
        while self.pending:
            cleanup = self.pending[-1]
            # A persistent audit veto must not starve the remaining descriptors.
            for attempt in range(_CLEANUP_ATTEMPTS):
                try:
                    cleanup()
                except BaseException as exc:
                    if isinstance(exc, KeyboardInterrupt):
                        if self.interruption is None:
                            self.interruption = exc
                        if attempt + 1 < _CLEANUP_ATTEMPTS:
                            continue
                    if self.cleanup_error is None:
                        self.cleanup_error = exc
                break
            self.pending.pop()


def _note_cleanup_failure(error: BaseException) -> None:
    note = "Storage cleanup failed. A temporary file may remain."
    try:
        notes = getattr(error, "__notes__", [])
        if type(notes) is list:
            if note not in notes:
                error.__notes__ = [*notes, note]
            # A host exception can discard writes or return a copy.
            visible = error.__notes__
            if type(visible) is list and note in visible:
                return
    except BaseException:
        pass

    # Preserve the host's original exception and cause even with read-only notes.
    notice = RuntimeError(note)
    notice.__cause__ = BaseException.__cause__.__get__(error)
    BaseException.__cause__.__set__(error, notice)


def run(work: Callable[[Operation], _T]) -> _T:
    """Perform work and finish its resource cleanup on the calling thread."""
    operation = Operation()
    primary: BaseException | None = None
    try:
        result = work(operation)
    except BaseException as exc:
        primary = exc
    finally:
        # A signal can also interrupt entry to clean() or its exception handler.
        for _ in range(_CLEANUP_ATTEMPTS):
            try:
                operation.clean()
                break
            except KeyboardInterrupt as exc:
                if operation.interruption is None:
                    operation.interruption = exc
    try:
        if operation.cleanup_error is not None:
            _note_cleanup_failure(operation.cleanup_error)
            if primary is not None and primary is not operation.cleanup_error:
                raise primary from operation.cleanup_error
            raise operation.cleanup_error
        if primary is not None:
            raise primary
        if operation.interruption is not None:
            raise operation.interruption
        return result
    finally:
        primary = None
        operation.interruption = None
        operation.cleanup_error = None
