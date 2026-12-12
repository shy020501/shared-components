import os
from pathlib import Path, PureWindowsPath
from tempfile import NamedTemporaryFile

import pytest
from shared_storage import LocalStorage, ObjectStat, Storage


def validate(key, overwrite=False):
    if not isinstance(overwrite, bool):
        raise TypeError
    if not isinstance(key, str) or PureWindowsPath(key).drive or "\\" in key or "\0" in key:
        raise ValueError
    for part in key.split("/"):
        if part in ("", ".", "..") or part.startswith(".shared-storage-"):
            raise ValueError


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
        self.put(key, source.read_bytes(), overwrite=overwrite)

    def download_to(self, key: str, destination: Path, *, overwrite: bool = False) -> None:
        validate(key, overwrite)
        data = self.get(key)
        temp = None
        try:
            with NamedTemporaryFile(dir=destination.parent, delete=False) as stream:
                temp = Path(stream.name)
                if os.write(stream.fileno(), data) != len(data):
                    raise OSError("short write")
                os.fsync(stream.fileno())
            if overwrite:
                os.replace(temp, destination)
            else:
                os.link(temp, destination)
        finally:
            if temp is not None:
                temp.unlink(missing_ok=True)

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
