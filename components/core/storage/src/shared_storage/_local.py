"""Local filesystem adapter. All path operations are relative to pinned directories."""

import errno
import os
import secrets
import stat
from collections.abc import Iterable, Iterator
from contextlib import suppress
from datetime import datetime, timezone
from pathlib import Path, PureWindowsPath

from ._api import ObjectStat
from ._operation import Operation, missing, run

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


class _MissingDirectory(FileNotFoundError):
    """The directory entry was confirmed absent relative to its pinned parent."""


def _directory(op: Operation, path: Path, *, create: bool = False, start: int | None = None) -> int:
    # Never resolve a path and reopen it. Even the caller's root can contain a link.
    flags = getattr(os, "O_PATH", os.O_RDONLY) | os.O_DIRECTORY | os.O_NOFOLLOW
    fd = op.open(path.anchor or ".", flags, dir_fd=start)
    parts = path.parts[1:] if path.anchor else path.parts
    for part in parts:
        if create and missing(fd.number, part):
            with suppress(FileExistsError):
                os.mkdir(part, 0o700, dir_fd=fd.number)
        try:
            child = op.open(part, flags, dir_fd=fd.number)
        except FileNotFoundError as exc:
            if missing(fd.number, part):
                raise _MissingDirectory(errno.ENOENT, "Directory missing", part) from exc
            raise
        fd.close()
        fd = child
    return fd.number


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


def _reader(op: Operation, parent: int, name: str) -> int:
    _info(parent, name)
    # Recheck the opened inode in case a FIFO or other special file won the race.
    fd = op.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=parent)
    _regular(os.fstat(fd.number))
    return fd.number


def _chunks(fd: int) -> Iterator[bytes]:
    while block := os.read(fd, _CHUNK):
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
    temporary = op.open_temporary(temp, flags, parent)
    fd = temporary.descriptor
    created = os.fstat(fd.number)
    for block in blocks:
        pending = memoryview(block)
        while pending:
            count = os.write(fd.number, pending)
            if not count:
                raise OSError(errno.EIO, "Incomplete write")
            pending = pending[count:]
    os.fsync(fd.number)
    fd.close()

    if not os.path.samestat(created, _info(parent, temp)):
        raise OSError(errno.ESTALE, "Temporary file changed")

    if overwrite:
        _check_target(parent, name, overwrite)
        temporary.replace(name)
    else:
        # link(2), not the preflight check, decides which writer wins.
        os.link(temp, name, src_dir_fd=parent, dst_dir_fd=parent, follow_symlinks=False)


class LocalStorage:
    """A dedicated local directory. No handles are retained between calls."""

    def __init__(self, root: Path) -> None:
        if os.name != "posix" or not hasattr(os, "O_NOFOLLOW"):
            raise NotImplementedError("LocalStorage requires POSIX no-follow directory operations")
        self._root = root.absolute()

        def initialize(op: Operation) -> os.stat_result:
            return os.fstat(_directory(op, self._root, create=True))

        self._identity = run(initialize)

    def _parent(self, op: Operation, path: Path, *, create: bool = False) -> int:
        try:
            root = _directory(op, self._root)
        except _MissingDirectory as exc:
            raise OSError(errno.ESTALE, "Storage root missing") from exc
        if not os.path.samestat(self._identity, os.fstat(root)):
            raise OSError(errno.ESTALE, "Storage root changed")
        return _directory(op, path.parent, create=create, start=root)

    def put(self, key: str, data: bytes, *, overwrite: bool = False) -> None:
        _validate_overwrite(overwrite)
        if not isinstance(data, bytes):
            raise TypeError("data must be bytes")
        path = _key(key)

        def write(op: Operation) -> None:
            parent = self._parent(op, path, create=True)
            _publish(op, parent, path.name, (data,), overwrite)

        return run(write)

    def get(self, key: str) -> bytes:
        path = _key(key)

        def read(op: Operation) -> bytes:
            source = _reader(op, self._parent(op, path), path.name)
            return b"".join(_chunks(source))

        return run(read)

    def put_file(self, key: str, source: Path, *, overwrite: bool = False) -> None:
        _validate_overwrite(overwrite)
        path = _key(key)

        source = source.absolute()

        def upload(op: Operation) -> None:
            origin = _directory(op, source.parent)
            fd = _reader(op, origin, source.name)
            parent = self._parent(op, path, create=True)
            _publish(op, parent, path.name, _chunks(fd), overwrite)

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
            fd = _reader(op, self._parent(op, path), path.name)
            output = _directory(op, destination.parent)
            _publish(op, output, destination.name, _chunks(fd), overwrite)

        return run(download)

    def _lookup(self, op: Operation, path: Path) -> int | None:
        try:
            parent = self._parent(op, path)
        except _MissingDirectory:
            return None
        try:
            _info(parent, path.name)
        except FileNotFoundError:
            return None
        return parent

    def exists(self, key: str) -> bool:
        path = _key(key)
        return run(lambda op: self._lookup(op, path) is not None)

    def stat(self, key: str) -> ObjectStat:
        path = _key(key)

        def describe(op: Operation) -> ObjectStat:
            info = _info(self._parent(op, path), path.name)
            return ObjectStat(info.st_size, datetime.fromtimestamp(info.st_mtime, timezone.utc))

        return run(describe)

    def delete(self, key: str) -> bool:
        path = _key(key)

        def remove(op: Operation) -> bool:
            parent = self._lookup(op, path)
            if parent is None:
                return False
            try:
                os.unlink(path.name, dir_fd=parent)
            except FileNotFoundError:
                # Never retry unlink: a new writer may already own this name.
                if missing(parent, path.name):
                    return False
                raise
            return True

        return run(remove)
