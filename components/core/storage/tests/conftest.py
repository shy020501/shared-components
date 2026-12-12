import os
import secrets
import stat
from contextlib import ExitStack, contextmanager
from pathlib import Path, PureWindowsPath

import pytest
from shared_storage import LocalStorage, ObjectStat, Storage


def validate(key, overwrite=False):
    if not isinstance(overwrite, bool):
        raise TypeError
    if not isinstance(key, str) or PureWindowsPath(key).drive or "\\" in key or "\0" in key:
        raise ValueError
    key.encode("utf-8", "strict")
    for part in key.split("/"):
        raw = os.fsencode(part)
        if os.fsdecode(raw) != part or b"/" in raw or b"\0" in raw:
            raise ValueError
        if part in ("", ".", "..") or part.startswith(".shared-storage-"):
            raise ValueError


@contextmanager
def host_parent(path):
    """Use only fixture paths and pin each real directory for the file adapter."""
    with ExitStack() as stack:
        parent = None
        for part in path.absolute().parent.parts:
            parent = os.open(part, os.O_RDONLY | os.O_NOFOLLOW | os.O_DIRECTORY, dir_fd=parent)
            stack.callback(os.close, parent)
        yield parent


def check_file(parent, name):
    try:
        info = os.stat(name, dir_fd=parent, follow_symlinks=False)
    except FileNotFoundError:
        return
    if not stat.S_ISREG(info.st_mode):
        raise OSError("Expected a regular file")


class MemoryStorage:
    """Small substitute for shared behaviour tests with trusted fixture paths."""

    def __init__(self) -> None:
        self.items: dict[str, bytes] = {}

    def put(self, key: str, data: bytes, *, overwrite: bool = False) -> None:
        validate(key, overwrite)
        if not isinstance(data, bytes):
            raise TypeError
        if not overwrite and self.exists(key):
            raise FileExistsError
        self.items[key] = data

    def get(self, key: str) -> bytes:
        if not self.exists(key):
            raise FileNotFoundError
        return self.items[key]

    def put_file(self, key: str, source: Path, *, overwrite: bool = False) -> None:
        validate(key, overwrite)
        with host_parent(source) as parent:
            check_file(parent, source.name)
            fd = os.open(source.name, os.O_RDONLY | os.O_NOFOLLOW, dir_fd=parent)
            with os.fdopen(fd, "rb") as stream:
                self.put(key, stream.read(), overwrite=overwrite)

    def download_to(self, key: str, destination: Path, *, overwrite: bool = False) -> None:
        validate(key, overwrite)
        name = destination.name
        if name in ("", "..") or name.startswith(".shared-storage-"):
            raise ValueError
        data = self.get(key)
        with host_parent(destination) as parent:
            check_file(parent, name)
            temp = f".shared-storage-{secrets.token_hex(16)}.tmp"
            flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW
            fd = os.open(temp, flags, 0o600, dir_fd=parent)
            try:
                with os.fdopen(fd, "wb") as stream:
                    if os.write(stream.fileno(), data) != len(data):
                        raise OSError("short write")
                    os.fsync(stream.fileno())
                if overwrite:
                    check_file(parent, name)
                    os.replace(temp, name, src_dir_fd=parent, dst_dir_fd=parent)
                    temp = None
                else:
                    os.link(temp, name, src_dir_fd=parent, dst_dir_fd=parent, follow_symlinks=False)
            finally:
                if temp is not None:
                    os.unlink(temp, dir_fd=parent)

    def exists(self, key: str) -> bool:
        validate(key)
        return key in self.items

    def stat(self, key: str) -> ObjectStat:
        return ObjectStat(len(self.get(key)))

    def delete(self, key: str) -> bool:
        validate(key)
        return self.items.pop(key, None) is not None


@pytest.fixture(params=["memory", "volume"])
def storage(request, tmp_path) -> Storage:
    backend = MemoryStorage() if request.param == "memory" else LocalStorage(tmp_path / "objects")
    assert isinstance(backend, Storage)
    return backend
