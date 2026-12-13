import errno
import os
from pathlib import Path

import pytest
from shared_storage import LocalStorage


def calls(store, key, source, destination):
    return (
        lambda: store.exists(key),
        lambda: store.get(key),
        lambda: store.stat(key),
        lambda: store.delete(key),
        lambda: store.put(key, b"new", overwrite=True),
        lambda: store.put_file(key, source, overwrite=True),
        lambda: store.download_to(key, destination, overwrite=True),
    )


@pytest.mark.parametrize(
    "key",
    [
        "",
        "/",
        "/abs",
        "a/",
        "a//b",
        ".",
        "..",
        "./a",
        "a/../b",
        "a/./b",
        "a\\b",
        "a\0b",
        "C:/a",
        "folder/.shared-storage-secret.tmp",
        None,
    ],
)
def test_invalid_keys_fail_before_io(storage, tmp_path, key):
    before = set(tmp_path.rglob("*"))
    for call in calls(storage, key, tmp_path / "missing", tmp_path / "output"):
        with pytest.raises(ValueError):
            call()
    assert set(tmp_path.rglob("*")) == before


@pytest.mark.parametrize("intermediate", [True, False])
def test_links_rejected_for_every_operation(tmp_path, intermediate):
    root, outside = tmp_path / "root", tmp_path / "outside"
    outside.mkdir()
    victim = outside / "file"
    victim.write_bytes(b"preserve")
    store = LocalStorage(root)
    store.put("good", b"ok")
    if intermediate:
        (root / "sub").symlink_to(outside)
    else:
        (root / "sub").mkdir()
        (root / "sub/file").symlink_to(victim)
    linked = root / "sub/file"
    for call in (
        *calls(store, "sub/file", victim, tmp_path / "output"),
        lambda: store.put_file("new", linked),
        lambda: store.download_to("good", linked, overwrite=True),
        lambda: store.download_to("good", linked),
    ):
        with pytest.raises(OSError) as raised:
            call()
        assert raised.value.errno in (errno.ELOOP, errno.ENOTDIR)
    assert not store.exists("new") and not (tmp_path / "output").exists()
    assert victim.read_bytes() == b"preserve"
    assert not list(tmp_path.rglob(".shared-storage-*"))


@pytest.mark.parametrize("method", ["get", "put_file", "download_to"])
@pytest.mark.parametrize("intermediate", [True, False])
def test_swap_before_open(tmp_path, monkeypatch, method, intermediate):
    root, outside = tmp_path / "volume", tmp_path / "outside"
    store = LocalStorage(root)
    store.put("good", b"ok")
    folder = (root if method == "get" else tmp_path) / "unsafe"
    folder.mkdir()
    outside.mkdir()
    path, victim = folder / "leaf", outside / "leaf"
    path.write_bytes(b"initial")
    victim.write_bytes(b"preserve")
    original = os.open
    swapped = False

    def swap(name, *args, **kwargs):
        nonlocal swapped
        trigger = "unsafe" if intermediate else "leaf"
        if not intermediate and method == "download_to":
            match = str(name).startswith(".shared-storage-")
        else:
            match = name == trigger
        if not swapped and match:
            swapped = True
            entry = folder if intermediate else path
            entry.rename(tmp_path / "saved")
            entry.symlink_to(outside if intermediate else victim)
        return original(name, *args, **kwargs)

    monkeypatch.setattr(os, "open", swap)
    with pytest.raises(OSError) as raised:
        if method == "get":
            store.get("unsafe/leaf")
        elif method == "put_file":
            store.put_file("new", path)
        else:
            store.download_to("good", path, overwrite=True)
    assert swapped and raised.value.errno in (errno.ELOOP, errno.ENOTDIR)
    assert not store.exists("new")
    assert victim.read_bytes() == b"preserve"
    assert not list(tmp_path.rglob(".shared-storage-*"))


@pytest.mark.parametrize("method", ["put", "download_to", "delete"])
@pytest.mark.parametrize("intermediate", [True, False])
def test_swap_at_publication_or_unlink(tmp_path, monkeypatch, method, intermediate):
    root, outside = tmp_path / "volume", tmp_path / "outside"
    store = LocalStorage(root)
    store.put("good", b"new")
    parent = (tmp_path if method == "download_to" else root) / "sub"
    parent.mkdir()
    outside.mkdir()
    target, victim = parent / "file", outside / "file"
    victim.write_bytes(b"preserve")
    target.write_bytes(b"old")
    syscall = "unlink" if method == "delete" else "replace"
    original = getattr(os, syscall)
    saved = tmp_path / "saved"
    swapped = False

    def swap(*args, **kwargs):
        nonlocal swapped
        swapped = True
        entry = parent if intermediate else target
        entry.rename(saved)
        entry.symlink_to(outside if intermediate else victim)
        return original(*args, **kwargs)

    with monkeypatch.context() as patch:
        patch.setattr(os, syscall, swap)
        if method == "delete":
            assert store.delete("sub/file")
        elif method == "put":
            store.put("sub/file", b"new", overwrite=True)
        else:
            store.download_to("good", target, overwrite=True)
    assert swapped and victim.read_bytes() == b"preserve"
    effective = saved / "file" if intermediate else target
    if method == "delete":
        assert not effective.exists() and not effective.is_symlink()
    else:
        assert effective.read_bytes() == b"new"
    assert not list(tmp_path.rglob(".shared-storage-*"))


def test_temporary_link_substitution(tmp_path, monkeypatch):
    store = LocalStorage(tmp_path)
    store.put("key", b"old")
    victim = tmp_path / "victim"
    victim.write_bytes(b"preserve")

    def swap(fd):
        (temp,) = tmp_path.glob(".shared-storage-*")
        temp.unlink()
        temp.symlink_to(victim)

    monkeypatch.setattr(os, "fsync", swap)
    with pytest.raises(OSError) as raised:
        store.put("key", b"new", overwrite=True)
    assert raised.value.errno == errno.ELOOP
    assert store.get("key") == b"old" and victim.read_bytes() == b"preserve"
    assert not list(tmp_path.glob(".shared-storage-*"))


def test_root_is_not_redirected(tmp_path):
    root = tmp_path / "volume"
    store = LocalStorage(root)
    root.rename(tmp_path / "old")
    with pytest.raises(OSError) as raised:
        store.exists("key")
    assert raised.value.errno == errno.ESTALE
    root.symlink_to(tmp_path / "old")
    with pytest.raises(OSError):
        LocalStorage(root / "nested")
    with pytest.raises(OSError):
        store.put("key", b"data")
    root.unlink()
    root.mkdir()
    with pytest.raises(OSError) as raised:
        store.delete("key")
    assert raised.value.errno == errno.ESTALE


def test_permission_denied_is_not_missing(tmp_path):
    root = tmp_path / "volume"
    store = LocalStorage(root)
    store.put("key", b"data")
    source, output = tmp_path / "source", tmp_path / "output"
    source.write_bytes(b"input")
    root.chmod(0)
    try:
        for call in calls(store, "key", source, output):
            with pytest.raises(PermissionError):
                call()
    finally:
        root.chmod(0o700)
    source.chmod(0)
    with pytest.raises(PermissionError):
        store.put_file("key", source, overwrite=True)
    assert store.get("key") == b"data"
    assert not output.exists()


def test_directory_fifo_and_invalid_arguments(tmp_path):
    store = LocalStorage(tmp_path)
    store.put("sub/key", b"ok")
    os.mkfifo(tmp_path / "pipe")
    for call in calls(store, "pipe", tmp_path / "sub/key", tmp_path / "out"):
        with pytest.raises(OSError) as raised:
            call()
        assert raised.value.errno == errno.EINVAL
    with pytest.raises(IsADirectoryError):
        store.stat("sub")
    with pytest.raises(TypeError):
        store.put("sub/key", "text")
    with pytest.raises(TypeError):
        store.put("sub/key", b"new", overwrite="false")
    for path in (Path("."), Path(".."), tmp_path / ".shared-storage-target"):
        with pytest.raises(ValueError):
            store.download_to("sub/key", path)
    assert store.get("sub/key") == b"ok"


def test_unwritable_destination_and_missing_parent(tmp_path):
    store = LocalStorage(tmp_path / "volume")
    store.put("key", b"data")
    output = tmp_path / "out"
    with pytest.raises(FileNotFoundError):
        store.download_to("key", output / "new")
    output.mkdir()
    previous = output / "previous"
    previous.write_bytes(b"old")
    output.chmod(0o500)
    try:
        with pytest.raises(PermissionError):
            store.download_to("key", previous, overwrite=True)
    finally:
        output.chmod(0o700)
    assert previous.read_bytes() == b"old"
    assert list(output.iterdir()) == [previous]


def test_directory_read_permission_without_o_path(tmp_path, monkeypatch):
    ancestor = tmp_path / "ancestor"
    store = LocalStorage(ancestor / "root")
    store.put("key", b"data")
    ancestor.chmod(0o100)
    try:
        if hasattr(os, "O_PATH"):
            assert store.get("key") == b"data"
            monkeypatch.delattr(os, "O_PATH")
        with pytest.raises(PermissionError):
            store.get("key")
    finally:
        ancestor.chmod(0o700)


@pytest.mark.parametrize("invalid", ["\udcc3\udca9", "\udfff", "bad/\ud800", "\udc80"])
def test_reject_surrogate_keys_without_touching_existing_bytes(storage, tmp_path, invalid):
    storage.put("é", b"original")
    for call in calls(storage, invalid, tmp_path / "missing", tmp_path / "out"):
        with pytest.raises(ValueError):
            call()
    assert storage.get("é") == b"original"
    assert not (tmp_path / "out").exists()


def test_non_utf8_filename_is_preserved(tmp_path):
    store = LocalStorage(tmp_path)
    raw_name = os.fsencode(tmp_path) + b"/\x80"
    with open(raw_name, "xb") as stream:
        stream.write(b"original")
    for call in calls(store, "\udc80", tmp_path / "missing", tmp_path / "out"):
        with pytest.raises(ValueError):
            call()
    with open(raw_name, "rb") as stream:
        assert stream.read() == b"original"


@pytest.mark.parametrize("exists", [True, False])
def test_reserved_download_destination(storage, tmp_path, exists):
    storage.put("key", b"new")
    destination = tmp_path / f".shared-storage-{'a' * 32}.tmp"
    if exists:
        destination.write_bytes(b"preserve")
    with pytest.raises(ValueError):
        storage.download_to("key", destination, overwrite=True)
    if exists:
        assert destination.read_bytes() == b"preserve"
    else:
        assert not destination.exists()


@pytest.mark.parametrize("intermediate", [True, False])
def test_host_path_links(storage, tmp_path, intermediate):
    storage.put("key", b"new")
    outside = tmp_path / "outside"
    outside.mkdir()
    victim = outside / "file"
    victim.write_bytes(b"preserve")
    path = tmp_path / "sub" / "file"
    if intermediate:
        path.parent.symlink_to(outside)
    else:
        path.parent.mkdir()
        path.symlink_to(victim)
    with pytest.raises(OSError):
        storage.put_file("copy", path)
    with pytest.raises(OSError):
        storage.download_to("key", path, overwrite=True)
    assert not storage.exists("copy")
    assert victim.read_bytes() == b"preserve"
    assert path.read_bytes() == b"preserve"


@pytest.mark.parametrize("download", [True, False])
def test_relative_file_paths_are_fixed_before_handoff(tmp_path, monkeypatch, download):
    import threading

    root = tmp_path / "objects"
    store = LocalStorage(root)
    store.put("saved", b"saved")
    first, second = tmp_path / "a", tmp_path / "b"
    for folder, data in ((first, b"a"), (second, b"b")):
        folder.mkdir()
        (folder / "input").write_bytes(data)
        (folder / "dest").write_bytes(data)
    monkeypatch.chdir(first)
    entered, changed = threading.Event(), threading.Event()
    original = os.open

    def change_cwd():
        if entered.wait(5):
            os.chdir(second)
            changed.set()

    def pause(*args, **kwargs):
        entered.set()
        assert changed.wait(5)
        return original(*args, **kwargs)

    changer = threading.Thread(target=change_cwd)
    changer.start()
    with monkeypatch.context() as patch:
        patch.setattr(os, "open", pause)
        if download:
            store.download_to("saved", Path("dest"), overwrite=True)
        else:
            store.put_file("copy", Path("input"))
    changer.join()
    assert Path.cwd() == second
    assert (second / "dest").read_bytes() == b"b"
    assert (first / "dest").read_bytes() == (b"saved" if download else b"a")
    if not download:
        assert store.get("copy") == b"a"
