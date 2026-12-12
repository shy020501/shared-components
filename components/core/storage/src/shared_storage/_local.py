"""Local filesystem adapter. All path operations are relative to pinned directories."""

import errno
import os
import secrets
import stat
from collections.abc import Iterable, Iterator
from contextlib import ExitStack, contextmanager, suppress
from datetime import datetime, timezone
from pathlib import Path, PureWindowsPath

from ._api import ObjectStat
from ._operation import Operation, run

_CHUNK = 1024 * 1024
_TEMP_PREFIX = ".shared-storage-"


def _key(key: str) -> Path:
    if not isinstance(key, str) or "\\" in key or "\0" in key or PureWindowsPath(key).drive:
        raise ValueError("Invalid storage key")
    # Reject surrogateescape aliases before Path or any filesystem operation.
    key.encode("utf-8", "strict")
    for part in key.split("/"):
        raw = os.fsencode(part)
        if (
            part in ("", ".", "..")
            or part.startswith(_TEMP_PREFIX)
            or os.fsdecode(raw) != part
            or b"/" in raw
            or b"\0" in raw
        ):
            raise ValueError("Invalid storage key")
    return Path(key)


@contextmanager
def _directory(path: Path, *, create: bool = False, start: int | None = None) -> Iterator[int]:
    # Never resolve a path and reopen it. Even the caller's root can contain a link.
    flags = getattr(os, "O_PATH", os.O_RDONLY) | os.O_DIRECTORY | os.O_NOFOLLOW
    fd = os.open(path.anchor or ".", flags, dir_fd=start)
    try:
        parts = path.parts[1:] if path.anchor else path.parts
        for part in parts:
            try:
                child = os.open(part, flags, dir_fd=fd)
            except FileNotFoundError:
                if not create:
                    raise
                with suppress(FileExistsError):
                    os.mkdir(part, 0o700, dir_fd=fd)
                child = os.open(part, flags, dir_fd=fd)
            old, fd = fd, child
            os.close(old)
        yield fd
    finally:
        os.close(fd)


def _regular(info: os.stat_result) -> os.stat_result:
    if stat.S_ISDIR(info.st_mode):
        raise IsADirectoryError(errno.EISDIR, "Expected an object file")
    if stat.S_ISLNK(info.st_mode):
        raise OSError(errno.ELOOP, "Symbolic links are not supported")
    if not stat.S_ISREG(info.st_mode):
        raise OSError(errno.EINVAL, "Expected a regular file")
    return info


def _info(parent: int, name: str) -> os.stat_result:
    return _regular(os.stat(name, dir_fd=parent, follow_symlinks=False))


@contextmanager
def _reader(parent: int, name: str) -> Iterator[int]:
    _info(parent, name)
    # Recheck the opened inode in case a FIFO or other special file won the race.
    fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=parent)
    try:
        _regular(os.fstat(fd))
        yield fd
    finally:
        os.close(fd)


def _chunks(op: Operation, fd: int) -> Iterator[bytes]:
    while block := os.read(fd, _CHUNK):
        op.checkpoint()
        yield block


def _check_target(parent: int, name: str, overwrite: bool) -> None:
    try:
        _info(parent, name)
    except FileNotFoundError:
        return
    if not overwrite:
        raise FileExistsError(errno.EEXIST, "Target already exists")


def _validate_overwrite(overwrite: bool) -> None:
    if not isinstance(overwrite, bool):
        raise TypeError("overwrite must be bool")


def _publish(
    op: Operation, parent: int, name: str, blocks: Iterable[bytes], overwrite: bool
) -> None:
    _check_target(parent, name, overwrite)
    temp = f"{_TEMP_PREFIX}{secrets.token_hex(16)}.tmp"
    flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW
    fd = os.open(temp, flags, 0o600, dir_fd=parent)
    try:
        try:
            created = os.fstat(fd)
            for block in blocks:
                pending = memoryview(block)
                while pending:
                    op.checkpoint()
                    count = os.write(fd, pending)
                    if not count:
                        raise OSError(errno.EIO, "Incomplete write")
                    pending = pending[count:]
            op.checkpoint()
            os.fsync(fd)
        finally:
            os.close(fd)

        if not os.path.samestat(created, _info(parent, temp)):
            raise OSError(errno.ESTALE, "Temporary file changed")

        def publish() -> None:
            nonlocal temp
            if overwrite:
                _check_target(parent, name, overwrite)
                os.replace(temp, name, src_dir_fd=parent, dst_dir_fd=parent)
                temp = ""
            else:
                # link(2), not the preflight check, decides which writer wins.
                os.link(temp, name, src_dir_fd=parent, dst_dir_fd=parent, follow_symlinks=False)

        op.commit(publish)
    finally:
        if temp:
            with suppress(FileNotFoundError):
                os.unlink(temp, dir_fd=parent)


class LocalStorage:
    """A dedicated local directory. No handles are retained between calls."""

    def __init__(self, root: Path) -> None:
        if os.name != "posix" or not hasattr(os, "O_NOFOLLOW"):
            raise NotImplementedError("LocalStorage requires POSIX no-follow directory operations")
        self._root = root.absolute()

        def initialize(op: Operation) -> os.stat_result:
            with _directory(self._root, create=True) as parent:
                return os.fstat(parent)

        self._identity = run(initialize)

    @contextmanager
    def _parent(self, path: Path, *, create: bool = False) -> Iterator[int]:
        with ExitStack() as stack:
            try:
                root = stack.enter_context(_directory(self._root))
            except FileNotFoundError as exc:
                raise OSError(errno.ESTALE, "Storage root missing") from exc
            if not os.path.samestat(self._identity, os.fstat(root)):
                raise OSError(errno.ESTALE, "Storage root changed")
            with _directory(path.parent, create=create, start=root) as parent:
                yield parent

    def put(self, key: str, data: bytes, *, overwrite: bool = False) -> None:
        _validate_overwrite(overwrite)
        if not isinstance(data, bytes):
            raise TypeError("data must be bytes")
        path = _key(key)

        def write(op: Operation) -> None:
            with self._parent(path, create=True) as parent:
                _publish(op, parent, path.name, (data,), overwrite)

        return run(write)

    def get(self, key: str) -> bytes:
        path = _key(key)

        def read(op: Operation) -> bytes:
            with self._parent(path) as parent, _reader(parent, path.name) as source:
                return b"".join(_chunks(op, source))

        return run(read)

    def put_file(self, key: str, source: Path, *, overwrite: bool = False) -> None:
        _validate_overwrite(overwrite)
        path = _key(key)

        source = source.absolute()

        def upload(op: Operation) -> None:
            with _directory(source.parent) as origin, _reader(origin, source.name) as fd:
                with self._parent(path, create=True) as parent:
                    _publish(op, parent, path.name, _chunks(op, fd), overwrite)

        return run(upload)

    def download_to(self, key: str, destination: Path, *, overwrite: bool = False) -> None:
        _validate_overwrite(overwrite)
        path = _key(key)
        if (
            not destination.name
            or destination.name == ".."
            or destination.name.startswith(_TEMP_PREFIX)
        ):
            raise ValueError("Invalid destination")

        destination = destination.absolute()

        def download(op: Operation) -> None:
            with self._parent(path) as parent, _reader(parent, path.name) as fd:
                with _directory(destination.parent) as output:
                    _publish(op, output, destination.name, _chunks(op, fd), overwrite)

        return run(download)

    def exists(self, key: str) -> bool:
        try:
            self.stat(key)
        except FileNotFoundError:
            return False
        return True

    def stat(self, key: str) -> ObjectStat:
        path = _key(key)

        def describe(op: Operation) -> ObjectStat:
            with self._parent(path) as parent:
                info = _info(parent, path.name)
                return ObjectStat(info.st_size, datetime.fromtimestamp(info.st_mtime, timezone.utc))

        return run(describe)

    def delete(self, key: str) -> bool:
        path = _key(key)

        def remove(op: Operation) -> None:
            with self._parent(path) as parent:
                _info(parent, path.name)
                op.commit(lambda: os.unlink(path.name, dir_fd=parent))

        try:
            run(remove)
        except FileNotFoundError:
            return False
        return True
