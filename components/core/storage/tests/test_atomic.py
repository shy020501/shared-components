import contextlib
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
    "point", ["entry", "handoff", "publish", "published", "exclusive", "unlink", "delete"]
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


def test_replace_releases_ownership_of_the_temporary_name(tmp_path, monkeypatch):
    store = LocalStorage(tmp_path)
    store.put("key", b"old")
    token = "a" * 32
    replacement = tmp_path / f".shared-storage-{token}.tmp"
    replace = os.replace

    def reuse_name(source, destination, **kwargs):
        replace(source, destination, **kwargs)
        replacement.write_bytes(b"another writer")

    monkeypatch.setattr(secrets, "token_hex", lambda _: token)
    monkeypatch.setattr(os, "replace", reuse_name)
    store.put("key", b"new", overwrite=True)
    assert store.get("key") == b"new"
    assert replacement.read_bytes() == b"another writer"


@pytest.mark.parametrize("failure", [errno.EIO, errno.EINTR])
def test_close_error_does_not_close_a_reused_descriptor(tmp_path, monkeypatch, failure):
    store = LocalStorage(tmp_path)
    store.put("key", b"old")
    open_fd, close_fd = os.open, os.close
    other = tmp_path / "consumer-file"
    standby = open_fd(other, os.O_RDWR | os.O_CREAT | os.O_EXCL, 0o600)
    created = None
    reused = None
    delayed_error = OSError(failure, "error reported after releasing the file descriptor")

    def identify(path, flags, *args, **kwargs):
        nonlocal created
        fd = open_fd(path, flags, *args, **kwargs)
        if str(path).startswith(".shared-storage-"):
            created = fd
        return fd

    def fail_after_close(fd):
        nonlocal reused
        close_fd(fd)
        if fd == created and reused is None:
            reused = os.dup2(standby, fd)
            raise delayed_error

    try:
        with monkeypatch.context() as patch:
            patch.setattr(os, "open", identify)
            patch.setattr(os, "close", fail_after_close)
            with pytest.raises(OSError) as caught:
                store.put("key", b"new", overwrite=True)

        assert caught.value is delayed_error
        assert reused == created and reused is not None
        os.write(reused, b"still open")
        os.lseek(reused, 0, os.SEEK_SET)
        assert os.read(reused, 10) == b"still open"
        assert store.get("key") == b"old"
        assert not list(tmp_path.glob(".shared-storage-*"))
    finally:
        if reused is not None:
            with contextlib.suppress(OSError):
                close_fd(reused)
        close_fd(standby)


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


@pytest.mark.parametrize("host", ["single", "idle"])
@pytest.mark.parametrize("operation", ["put", "put_file", "download_to"])
@pytest.mark.parametrize(
    "point", ["repeat_boundary", "repeat_clean", "repeat_unlink", "close_reuse", "copy"]
)
def test_real_signals_during_cleanup_and_transfer(tmp_path, operation, point, host):
    run_probe(tmp_path, operation, point, "_publish", host)


@pytest.mark.parametrize("point", ["emfile", "audit"])
def test_temporary_acquisition_fails_without_publishing(tmp_path, point):
    run_failure_probe(tmp_path, point)


@pytest.mark.parametrize("event", ["open", "os.rename", "os.remove"])
@pytest.mark.parametrize("method", ["put", "put_file", "download_to"])
def test_audit_stop_iteration_is_preserved(tmp_path, event, method):
    run_failure_probe(tmp_path, "audit_stop_iteration", event, method)


@pytest.mark.parametrize(
    ("method", "part"),
    [
        ("exists", "group"),
        ("delete", "group"),
        ("put", "group"),
        ("delete", "key"),
        ("exists", "."),
        ("delete", "volume"),
    ],
)
def test_audit_refusal_is_not_a_missing_key(tmp_path, method, part):
    run_failure_probe(tmp_path, "denied_key", method, part)


@pytest.mark.parametrize("state", ["partial", "published"])
@pytest.mark.parametrize("error", ["interrupt", "permission", "readonly", "invalid"])
def test_persistent_cleanup_veto_releases_other_resources(tmp_path, state, error):
    run_failure_probe(tmp_path, "denied_cleanup", state, error)


@pytest.mark.parametrize("recreate", [False, True])
def test_concurrent_delete_never_retries_unlink(tmp_path, monkeypatch, recreate):
    store = LocalStorage(tmp_path)
    store.put("key", b"old")
    unlink = os.unlink
    attempts = []

    def race(name, **kwargs):
        attempts.append(name)
        if len(attempts) == 1:
            (tmp_path / "key").rename(tmp_path / "saved")
        try:
            unlink(name, **kwargs)
        except FileNotFoundError:
            if recreate:
                (tmp_path / "key").write_bytes(b"replacement")
            raise

    with monkeypatch.context() as patch:
        patch.setattr(os, "unlink", race)
        if recreate:
            with pytest.raises(FileNotFoundError):
                store.delete("key")
        else:
            assert store.delete("key") is False
    assert attempts == ["key"]
    assert store.get("saved") == b"old"
    if recreate:
        assert store.get("key") == b"replacement"


@pytest.mark.parametrize("state", ["partial", "published"])
@pytest.mark.parametrize("boundary", ["handler", "continue", "after_retry"])
def test_cleanup_finishes_after_interrupting_the_retry(tmp_path, boundary, state):
    run_failure_probe(tmp_path, "interrupted_cleanup", boundary, state)


def run_failure_probe(tmp_path, *args):
    script = Path(__file__).with_name("interrupt_probe.py")
    subprocess.run([sys.executable, str(script), str(tmp_path), *args], check=True, timeout=15)


@pytest.mark.parametrize("worker", [False, True])
def test_file_work_stays_on_the_calling_thread(tmp_path, monkeypatch, worker):
    store = LocalStorage(tmp_path)
    opened, published = set(), set()
    original_open, original_link = os.open, os.link

    def record_open(*args, **kwargs):
        opened.add(threading.get_ident())
        return original_open(*args, **kwargs)

    def record_link(*args, **kwargs):
        published.add(threading.get_ident())
        return original_link(*args, **kwargs)

    def no_thread(*args, **kwargs):
        raise AssertionError("Storage attempted to start a thread")

    def write():
        import _thread

        with monkeypatch.context() as patch:
            patch.setattr(threading.Thread, "start", no_thread)
            patch.setattr(threading, "_start_new_thread", no_thread, raising=False)
            patch.setattr(threading, "_start_joinable_thread", no_thread, raising=False)
            patch.setattr(_thread, "start_new_thread", no_thread)
            patch.setattr(_thread, "start_joinable_thread", no_thread, raising=False)
            patch.setattr(os, "open", record_open)
            patch.setattr(os, "link", record_link)
            store.put("first", b"data")
        return threading.get_ident()

    if worker:
        with ThreadPoolExecutor(max_workers=1) as pool:
            caller = pool.submit(write).result()
    else:
        caller = write()
    assert opened == published == {caller}
    assert store.get("first") == b"data"


def test_host_pool_controls_the_lifetime_of_a_running_write(tmp_path, monkeypatch):
    store = LocalStorage(tmp_path)
    store.put("key", b"old")
    entered, resume = Event(), Event()
    write = os.write

    def paused_write(fd, data):
        entered.set()
        assert resume.wait(5)
        return write(fd, data)

    monkeypatch.setattr(os, "write", paused_write)
    with ThreadPoolExecutor(max_workers=1) as pool:
        pending = pool.submit(store.put, "key", b"new", overwrite=True)
        try:
            assert entered.wait(5)
            assert not pending.cancel()
            assert store.get("key") == b"old"
        finally:
            resume.set()
        pending.result(5)
    assert store.get("key") == b"new"
    assert not list(tmp_path.glob(".shared-storage-*"))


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
