from dataclasses import FrozenInstanceError
from datetime import timedelta
from pathlib import Path

import pytest
from shared_storage import LocalStorage, ObjectStat, Storage


class MemoryStorage:
    """Small substitute for shared behaviour tests with trusted fixture paths."""

    def __init__(self) -> None:
        self.items: dict[str, bytes] = {}

    def put(self, key: str, data: bytes, *, overwrite: bool = False) -> None:
        if not overwrite and self.exists(key):
            raise FileExistsError
        self.items[key] = data

    def get(self, key: str) -> bytes:
        if not self.exists(key):
            raise FileNotFoundError
        return self.items[key]

    def put_file(self, key: str, source: Path, *, overwrite: bool = False) -> None:
        self.put(key, source.read_bytes(), overwrite=overwrite)

    def download_to(self, key: str, destination: Path, *, overwrite: bool = False) -> None:
        data = self.get(key)
        with destination.open("wb" if overwrite else "xb") as stream:
            stream.write(data)

    def exists(self, key: str) -> bool:
        return key in self.items

    def stat(self, key: str) -> ObjectStat:
        return ObjectStat(len(self.get(key)))

    def delete(self, key: str) -> bool:
        return self.items.pop(key, None) is not None


@pytest.fixture(params=["memory", "volume"])
def storage(request, tmp_path) -> Storage:
    backend = MemoryStorage() if request.param == "memory" else LocalStorage(tmp_path / "objects")
    assert isinstance(backend, Storage)
    return backend


@pytest.mark.parametrize(
    "data", [b"", b"abc", bytes(range(256)) * 8193], ids=["empty", "small", "multi"]
)
def test_round_trip(storage, tmp_path, data):
    key, copy = "a/한글/42", "a/한글/43"
    source, destination = tmp_path / "input", tmp_path / "out"
    source.write_bytes(data)
    assert storage.put(key, data) is None
    assert storage.put_file(copy, source) is None
    assert storage.get(key) == storage.get(copy) == source.read_bytes() == data
    assert storage.download_to(copy, destination) is None
    assert destination.read_bytes() == data
    for name in (key, copy):
        assert storage.exists(name) is True
        info = storage.stat(name)
        assert isinstance(info, ObjectStat) and info.size_bytes == len(data)
        with pytest.raises(FrozenInstanceError):
            info.size_bytes = 1
        assert storage.delete(name) is True
        assert storage.delete(name) is False
        assert storage.exists(name) is False


def test_missing(storage, tmp_path):
    key = "missing/nested/key"
    output = tmp_path / "out"
    output.write_bytes(b"preserve")
    assert not storage.exists(key)
    assert not storage.delete(key)
    with pytest.raises(FileNotFoundError):
        storage.stat(key)
    with pytest.raises(FileNotFoundError):
        storage.get(key)
    with pytest.raises(FileNotFoundError):
        storage.download_to(key, output, overwrite=True)
    with pytest.raises(FileNotFoundError):
        storage.put_file(key, tmp_path / "missing")
    assert output.read_bytes() == b"preserve"
    assert not storage.exists(key)


def test_conflicts_and_explicit_overwrite(storage, tmp_path):
    source, output = tmp_path / "source", tmp_path / "out"
    source.write_bytes(b"third")
    output.write_bytes(b"old")
    storage.put("key", b"first")
    with pytest.raises(FileExistsError):
        storage.put("key", b"second")
    with pytest.raises(FileExistsError):
        storage.put_file("key", source)
    with pytest.raises(FileExistsError):
        storage.download_to("key", output)
    assert storage.get("key") == b"first"
    assert output.read_bytes() == b"old"
    storage.put("key", b"second", overwrite=True)
    assert storage.get("key") == b"second"
    storage.put_file("key", source, overwrite=True)
    storage.download_to("key", output, overwrite=True)
    assert output.read_bytes() == storage.get("key") == source.read_bytes() == b"third"


def test_relative_root_bound_at_creation_and_persistent(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    storage = LocalStorage(Path("nested/root"))
    monkeypatch.chdir(tmp_path / "nested")
    storage.put("key", b"data")
    reopened = LocalStorage(Path("root"))
    assert reopened.get("key") == b"data"
    assert reopened.stat("key").modified_at.utcoffset() == timedelta(0)
    assert ObjectStat(1).modified_at is None
