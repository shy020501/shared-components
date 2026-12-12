"""Own filesystem resources for one synchronous call."""

import os
from collections import deque
from collections.abc import Callable
from functools import partial
from itertools import chain, starmap
from typing import TypeVar

_T = TypeVar("_T")


class _Descriptor:
    def __init__(self) -> None:
        self.acquired: deque[int] = deque(maxlen=1)
        self.closed: deque[None] = deque(maxlen=1)

    @property
    def number(self) -> int:
        return self.acquired[0]

    def open(self, path: str, flags: int, mode: int, dir_fd: int | None) -> None:
        # Publish the returned descriptor to its registered cleanup in C,
        # before Python can deliver a pending SIGINT.
        opener = partial(os.open, dir_fd=dir_fd)
        self.acquired.extend(starmap(opener, ((path, flags, mode),)))

    def close(self) -> None:
        if self.acquired and not self.closed:
            # The OS can release the number even when close reports an error.
            # Record dispatch and call native close in the same C iterator.
            close = starmap(os.close, ((self.number,),))
            self.closed.extend(chain((None,), close))


class _Temporary:
    def __init__(self, name: str, parent: int) -> None:
        self.descriptor = _Descriptor()
        self.name = name
        self.parent = parent
        self.removed: deque[None] = deque(maxlen=1)

    def replace(self, target: str) -> None:
        replace = partial(os.replace, src_dir_fd=self.parent, dst_dir_fd=self.parent)
        self.removed.extend(starmap(replace, ((self.name, target),)))

    def unlink(self) -> None:
        if self.descriptor.acquired and not self.removed:
            try:
                unlink = partial(os.unlink, dir_fd=self.parent)
                self.removed.extend(starmap(unlink, ((self.name,),)))
            except FileNotFoundError:
                self.removed.append(None)


class Operation:
    def __init__(self) -> None:
        self.pending: list[Callable[[], None]] = []
        self.cleanup_error: BaseException | None = None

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
            try:
                cleanup()
            except KeyboardInterrupt:
                raise
            except BaseException as exc:
                if self.cleanup_error is None:
                    self.cleanup_error = exc
            self.pending.pop()


def run(work: Callable[[Operation], _T]) -> _T:
    """Perform work and finish its resource cleanup on the calling thread."""
    operation = Operation()
    primary: BaseException | None = None
    try:
        try:
            result = work(operation)
        except BaseException as exc:
            primary = exc
        finally:
            operation.clean()
    except KeyboardInterrupt as exc:
        if primary is None:
            primary = exc
        while True:
            try:
                operation.clean()
                break
            except KeyboardInterrupt as exc:
                # A retry continues the cleanup ledger. Native calls that
                # succeeded already have receipts, even if interrupted on return.
                if primary is None:
                    primary = exc
    try:
        if primary is not None:
            raise primary
        if operation.cleanup_error is not None:
            raise operation.cleanup_error
        return result
    finally:
        primary = None
        operation.cleanup_error = None
