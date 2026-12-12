import errno
import os
from dataclasses import FrozenInstanceError
from datetime import timedelta
from pathlib import Path

import pytest
from shared_storage import LocalStorage, ObjectStat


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


@pytest.mark.parametrize("invalid", [0, 1, None, "false"])
def test_validate_overwrite_before_io(storage, tmp_path, invalid):
    before = set(tmp_path.rglob("*"))
    with pytest.raises(TypeError):
        storage.put("new/path", b"data", overwrite=invalid)
    with pytest.raises(TypeError):
        storage.put_file("key", tmp_path / "missing", overwrite=invalid)
    with pytest.raises(TypeError):
        storage.download_to("missing", tmp_path / "missing/file", overwrite=invalid)
    assert set(tmp_path.rglob("*")) == before
    assert not storage.exists("new/path")


def test_download_failure_preserves_target(storage, tmp_path, monkeypatch):
    output = tmp_path / "out"
    output.write_bytes(b"old")
    storage.put("key", b"new")
    before = set(tmp_path.rglob("*"))
    write = os.write

    def fail(fd, data):
        write(fd, data[:1])
        raise OSError(errno.ENOSPC, "no space")

    with monkeypatch.context() as patch:
        patch.setattr(os, "write", fail)
        with pytest.raises(OSError) as raised:
            storage.download_to("key", output, overwrite=True)
    assert raised.value.errno == errno.ENOSPC
    assert output.read_bytes() == b"old"
    assert set(tmp_path.rglob("*")) == before
