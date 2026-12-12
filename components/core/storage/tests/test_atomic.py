import errno
import os
import secrets
import subprocess
import sys
import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Barrier, Event

import pytest
from shared_storage import LocalStorage


@pytest.mark.parametrize("operation", ["put", "put_file", "download_to"])
def test_one_winner_even_when_both_writers_reach_publication(tmp_path, monkeypatch, operation):
    store = LocalStorage(tmp_path / "volume")
    output = tmp_path / "output"
    for label in ["a", "b"]:
        store.put(label, label.encode())
        (tmp_path / label).write_bytes(label.encode())
    link = os.link
    ready = Barrier(2, timeout=10)

    def simultaneous(*args, **kwargs):
        ready.wait()
        return link(*args, **kwargs)

    def save(label):
        try:
            if operation == "put":
                store.put("nested/key", label.encode())
            elif operation == "put_file":
                store.put_file("nested/key", tmp_path / label)
            else:
                store.download_to(label, output)
        except FileExistsError:
            return None
        return label.encode()

    monkeypatch.setattr(os, "link", simultaneous)
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(save, ["a", "b"]))
    assert results.count(None) == 1
    actual = output.read_bytes() if operation == "download_to" else store.get("nested/key")
    assert actual in results
    assert not list(tmp_path.rglob(".shared-storage-*"))


def test_overwrite_last_publication_wins(tmp_path, monkeypatch):
    store = LocalStorage(tmp_path / "volume")
    store.put("key", b"old")
    data = b"a" * (2**20 + 7)
    source = tmp_path / "source"
    source.write_bytes(data)
    writing, resume = Event(), Event()
    write = os.write

    def pause(fd, pending):
        count = write(fd, pending)
        if not writing.is_set():
            writing.set()
            assert resume.wait(10)
        return count

    monkeypatch.setattr(os, "write", pause)
    with ThreadPoolExecutor(max_workers=1) as pool:
        first = pool.submit(store.put_file, "key", source, overwrite=True)
        try:
            assert writing.wait(10)
            assert store.get("key") == b"old"
            store.put("key", b"second", overwrite=True)
            assert store.get("key") == b"second"
        finally:
            resume.set()
        first.result()
    assert store.get("key") == data
    assert not list(tmp_path.rglob(".shared-storage-*"))


@pytest.mark.parametrize("operation", ["put", "put_file", "download_to"])
@pytest.mark.parametrize("fault", ["space", "interrupt", "fsync", "replace", "link", "zero"])
def test_failed_write_keeps_previous_state(tmp_path, monkeypatch, operation, fault):
    store = LocalStorage(tmp_path / "volume")
    overwrite = fault != "link"
    target = tmp_path / "output"
    if overwrite:
        store.put("key", b"old")
        target.write_bytes(b"old")
    store.put("input", b"new")
    source = tmp_path / "input"
    source.write_bytes(b"new")
    write = os.write

    def fail(*args, **kwargs):
        if fault == "zero":
            return 0
        if fault in {"space", "interrupt"}:
            write(args[0], args[1][:1])
            if fault == "interrupt":
                raise KeyboardInterrupt
        raise OSError(errno.ENOSPC, "no space")

    method = fault if fault in {"fsync", "replace", "link"} else "write"
    with monkeypatch.context() as patch:
        patch.setattr(os, method, fail)
        with pytest.raises(KeyboardInterrupt if fault == "interrupt" else OSError) as raised:
            if operation == "put":
                store.put("key", b"new", overwrite=overwrite)
            elif operation == "put_file":
                store.put_file("key", source, overwrite=overwrite)
            else:
                store.download_to("input", target, overwrite=overwrite)
    if fault != "interrupt":
        assert raised.value.errno == (errno.EIO if fault == "zero" else errno.ENOSPC)
    if overwrite:
        assert store.get("key") == target.read_bytes() == b"old"
    else:
        assert not store.exists("key") and not target.exists()
    assert source.read_bytes() == store.get("input") == b"new"
    assert not list(tmp_path.rglob(".shared-storage-*"))


@pytest.mark.parametrize("download", [True, False])
def test_read_error_after_first_block(tmp_path, monkeypatch, download):
    store = LocalStorage(tmp_path / "volume")
    source, output = tmp_path / "source", tmp_path / "output"
    source.write_bytes(b"new")
    output.write_bytes(b"old")
    store.put("input", b"new")
    store.put("key", b"old")
    read = os.read

    def partial(fd, size):
        if os.lseek(fd, 0, os.SEEK_CUR):
            raise OSError(errno.EIO, "read error")
        return read(fd, 1)

    with monkeypatch.context() as patch:
        patch.setattr(os, "read", partial)
        with pytest.raises(OSError, match="read error"):
            if download:
                store.download_to("input", output, overwrite=True)
            else:
                store.put_file("key", source, overwrite=True)
    assert store.get("key") == output.read_bytes() == b"old"
    assert not list(tmp_path.rglob(".shared-storage-*"))


def test_short_writes_are_retried(tmp_path, monkeypatch):
    store = LocalStorage(tmp_path)
    write = os.write
    monkeypatch.setattr(os, "write", lambda fd, data: write(fd, data[:2]))
    store.put("key", b"abcdefg")
    assert store.get("key") == b"abcdefg"


def test_no_descriptor_leaks_on_copy_failure(tmp_path, monkeypatch):
    store = LocalStorage(tmp_path / "volume")
    store.put("key", b"data")
    handles = set()
    original_open, original_close = os.open, os.close

    def tracked_open(*args, **kwargs):
        fd = original_open(*args, **kwargs)
        handles.add(fd)
        return fd

    def tracked_close(fd):
        handles.remove(fd)
        original_close(fd)

    def fail(fd, data):
        raise InterruptedError

    with monkeypatch.context() as patch:
        patch.setattr(os, "open", tracked_open)
        patch.setattr(os, "close", tracked_close)
        patch.setattr(os, "write", fail)
        with pytest.raises(InterruptedError):
            store.download_to("key", tmp_path / "out")
    assert not handles
    assert not list(tmp_path.rglob(".shared-storage-*"))


@pytest.mark.parametrize("host", ["single", "idle"])
@pytest.mark.parametrize("point", ["before", "after", "close"])
@pytest.mark.parametrize(
    ("operation", "stage"),
    [
        ("put", "_publish"),
        ("put_file", "_publish"),
        ("download_to", "_publish"),
        ("put_file", "_reader"),
        ("put", "_directory"),
    ],
)
def test_sigint_at_descriptor_boundaries(tmp_path, operation, point, stage, host):
    run_probe(tmp_path, operation, point, stage, host)


@pytest.mark.parametrize(
    "point", ["startup", "handoff", "publish", "published", "exclusive", "unlink", "delete"]
)
def test_sigint_at_publication(tmp_path, point):
    operation = "delete" if point == "delete" else "put"
    run_probe(tmp_path, operation, point, "_publish", "idle")


def run_probe(tmp_path, operation, point, stage, host):
    script = Path(__file__).with_name("interrupt_probe.py")
    subprocess.run(
        [
            sys.executable,
            "-c",
            "import runpy, sys; runpy.run_path(sys.argv.pop(1), run_name='__main__')",
            str(script),
            str(tmp_path),
            operation,
            point,
            stage,
            host,
        ],
        check=True,
        timeout=15,
    )


def test_existing_temporary_name_is_never_removed(tmp_path, monkeypatch):
    store = LocalStorage(tmp_path)
    collision = tmp_path / f".shared-storage-{'a' * 32}.tmp"
    collision.write_bytes(b"in use")
    monkeypatch.setattr(secrets, "token_hex", lambda n: "a" * (2 * n))
    with pytest.raises(FileExistsError):
        store.put("new", b"data")
    assert collision.read_bytes() == b"in use" and not store.exists("new")


def test_preserve_already_blocked_sigint(tmp_path):
    import signal

    original = signal.pthread_sigmask(signal.SIG_BLOCK, {signal.SIGINT})
    try:
        store = LocalStorage(tmp_path)
        store.put("key", b"data")
        assert store.get("key") == b"data"
        with pytest.raises(FileExistsError):
            store.put("key", b"new")
        assert signal.pthread_sigmask(signal.SIG_BLOCK, set()) == original | {signal.SIGINT}
    finally:
        signal.pthread_sigmask(signal.SIG_SETMASK, original)


def test_does_not_change_signal_configuration(tmp_path, monkeypatch):
    import signal

    def forbidden(*args):
        raise AssertionError("storage touched the process signal policy")

    monkeypatch.setattr(signal, "pthread_sigmask", forbidden, raising=False)
    monkeypatch.setattr(signal, "signal", forbidden)
    store = LocalStorage(tmp_path / "objects")
    store.put("key", b"hello")
    assert store.get("key") == b"hello"
    assert store.delete("key")


def test_thread_creation_failure(tmp_path, monkeypatch):
    from shared_storage import _startup

    store = LocalStorage(tmp_path)

    def fail():
        raise RuntimeError("no thread available")

    with monkeypatch.context() as patch:
        patch.setattr(_startup, "_launch_args", lambda entry: (fail, ()))
        with pytest.raises(RuntimeError, match="no thread available"):
            store.put("key", b"data")
    assert not list(tmp_path.iterdir())


def test_owner_failure_revokes_pending_publication(tmp_path, monkeypatch):
    from shared_storage._operation import Operation

    store = LocalStorage(tmp_path)
    store.put("key", b"old")
    commit, publish = Operation.commit, Operation.publish
    revoked = Event()
    denied = PermissionError("publication wait denied")

    def fail_wait():
        raise denied

    def commit_then_fail(operation, action):
        operation.release.wait = fail_wait
        try:
            commit(operation, action)
        finally:
            revoked.set()

    def publish_after_revoke(operation, action):
        assert revoked.wait(5)
        publish(operation, action)

    with monkeypatch.context() as patch:
        patch.setattr(Operation, "commit", commit_then_fail)
        patch.setattr(Operation, "publish", publish_after_revoke)
        with pytest.raises(PermissionError) as error:
            store.put("key", b"new", overwrite=True)
    assert error.value is denied
    assert store.get("key") == b"old"
    assert not list(tmp_path.glob(".shared-storage-*"))


def test_unpublished_write_cannot_return_success(tmp_path, monkeypatch):
    from shared_storage._operation import Operation

    store = LocalStorage(tmp_path)
    store.put("key", b"old")
    with monkeypatch.context() as patch:
        patch.setattr(Operation, "publish", lambda operation, action: None)
        with pytest.raises(InterruptedError, match="publication did not complete"):
            store.put("key", b"new", overwrite=True)
    assert store.get("key") == b"old"
    assert not list(tmp_path.glob(".shared-storage-*"))


def test_only_one_owner_and_publish_on_caller(tmp_path, monkeypatch):
    store = LocalStorage(tmp_path)
    opened, published = set(), set()
    original_open, original_link = os.open, os.link

    def record_open(*args, **kwargs):
        opened.add(threading.get_ident())
        return original_open(*args, **kwargs)

    def record_link(*args, **kwargs):
        published.add(threading.get_ident())
        return original_link(*args, **kwargs)

    monkeypatch.setattr(os, "open", record_open)
    monkeypatch.setattr(os, "link", record_link)
    store.put("first", b"data")
    (owner,) = opened
    assert owner not in sys._current_frames()
    assert published == {threading.get_ident()}
    opened.clear()
    published.clear()
    with ThreadPoolExecutor(max_workers=1) as pool:
        pool.submit(store.put, "second", b"data").result()
    assert len(opened) == 1 and opened == published


@pytest.mark.parametrize(
    "point",
    [
        "line",
        "return",
        "before",
        "after",
        "owner_delay",
        "recovery_failure",
        "second_interrupt",
        "trace_work",
        "audit_trace",
        "unreported_exit",
        "host_dummy",
    ]
    + (
        [
            "monitor",
            "monitor_launch_error",
            "monitor_entry",
            "monitor_entry_cancel",
            "monitor_owner",
        ]
        if sys.version_info >= (3, 12)
        else []
    )
    + (["audit", "audit_error", "audit_interrupt"] if sys.version_info >= (3, 13) else [])
    + (
        ["sentinel_error", "legacy_put", "legacy_delete", "legacy_cleanup", "legacy_snapshot"]
        if sys.version_info < (3, 13)
        else []
    ),
)
def test_native_startup_interrupt(tmp_path, point):
    script = Path(__file__).with_name("start_probe.py")
    subprocess.run(
        [sys.executable, str(script), str(tmp_path), point],
        check=True,
        timeout=15,
    )


def test_no_restart_after_completed_thread(tmp_path, monkeypatch):
    from shared_storage._startup import NativeOwner

    store = LocalStorage(tmp_path)
    start, join = NativeOwner.start, NativeOwner.join
    calls = 0
    interrupted = False

    def count_starts(worker):
        nonlocal calls
        calls += 1
        return start(worker)

    def interrupt_after_join(worker):
        nonlocal interrupted
        join(worker)
        if not interrupted:
            interrupted = True
            raise KeyboardInterrupt

    with monkeypatch.context() as patch:
        patch.setattr(NativeOwner, "start", count_starts)
        patch.setattr(NativeOwner, "join", interrupt_after_join)
        with pytest.raises(KeyboardInterrupt):
            store.put("key", b"published")
    assert calls == 1
    assert store.get("key") == b"published"


def test_unsupported_native_start_before_io(tmp_path, monkeypatch):
    from shared_storage import _startup

    with monkeypatch.context() as patch:
        patch.setattr(_startup, "_start_joinable", None)
        patch.setattr(_startup, "_set_sentinel", None)
        with pytest.raises(NotImplementedError):
            LocalStorage(tmp_path / "uncreated")
    assert not list(tmp_path.iterdir())


def test_failed_operations_release_arguments_without_cyclic_gc(tmp_path, monkeypatch):
    import gc
    import weakref

    class Marker:
        pass

    class Payload(bytes):
        pass

    store = LocalStorage(tmp_path)
    store.put("key", b"old")
    source = tmp_path / "input"
    source.write_bytes(b"data")
    markers = []

    def fail(fd, pending):
        tag = Marker()
        markers.append(weakref.ref(tag))
        raise OSError(errno.ENOSPC, "no space")

    def write():
        data = Payload(b"data")
        data.tag = Marker()
        markers.append(weakref.ref(data.tag))
        try:
            store.put("key", data)
        except FileExistsError:
            pass
        try:
            store.put_file("key", source, overwrite=True)
        except OSError as exc:
            assert exc.errno == errno.ENOSPC

    monkeypatch.setattr(os, "write", fail)
    enabled = gc.isenabled()
    gc.disable()
    try:
        for _ in range(20):
            write()
        assert len(markers) == 40
        assert all(ref() is None for ref in markers)
    finally:
        if enabled:
            gc.enable()


@pytest.mark.parametrize(
    "feature", ["implementation", "free_threaded", "gil_disabled", "gil_unknown"]
)
def test_unsupported_main_thread_before_io(tmp_path, monkeypatch, feature):
    from types import SimpleNamespace

    with monkeypatch.context() as patch:
        if feature == "implementation":
            patch.setattr(sys, "implementation", SimpleNamespace(name="other"))
        elif feature == "free_threaded":
            patch.setattr(sys, "abiflags", "t", raising=False)
        else:
            patch.setattr(sys, "version_info", (3, 13))
            query = (lambda: False) if feature == "gil_disabled" else None
            patch.setattr(sys, "_is_gil_enabled", query, raising=False)
        with pytest.raises(NotImplementedError):
            LocalStorage(tmp_path / "uncreated")
    assert not list(tmp_path.iterdir())
