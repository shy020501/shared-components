"""Run in a fresh interpreter so real SIGINT never reaches the test runner."""

import errno
import inspect
import os
import resource
import signal
import sys
import threading
from contextlib import suppress
from pathlib import Path

from shared_storage import LocalStorage
from shared_storage._operation import Operation, _Descriptor, _Temporary, run


def open_handles():
    handles = set()
    for fd in range(3, 128):
        with suppress(OSError):
            os.fstat(fd)
            handles.add(fd)
    return handles


def probe(folder: Path, operation: str, point: str, stage: str, idle: bool):
    store = LocalStorage(folder / "volume")
    store.put("key", b"old")
    store.put("input", b"new")
    source, target = folder / "input", folder / "output"
    source.write_bytes(b"new")
    target.write_bytes(b"old")
    handler = signal.getsignal(signal.SIGINT)
    mask = signal.pthread_sigmask(signal.SIG_BLOCK, {signal.SIGUSR1})
    stop = threading.Event()
    sleeper = threading.Thread(target=stop.wait)
    if idle:
        sleeper.start()
    before = open_handles()
    threads = set(threading.enumerate())
    armed = None
    target_descriptor = None
    opened = 0
    interrupts = 0
    standby = os.open(os.devnull, os.O_RDONLY) if point == "close_reuse" else None
    reused = None
    lines, first = inspect.getsourcelines(run)
    cleanup_line = first + next(
        index for index, line in enumerate(lines) if "operation.clean()" in line
    )

    def interrupt():
        nonlocal interrupts
        interrupts += 1
        signal.raise_signal(signal.SIGINT)

    def profile(frame, event, func):
        nonlocal armed, opened, target_descriptor, reused
        if interrupts:
            return
        code = frame.f_code
        name = getattr(func, "__name__", None)
        bound = getattr(func, "__self__", None)
        if code is Operation.open.__code__ and point == "entry" and event == "call":
            interrupt()
        if code is _Descriptor.open.__code__:
            caller = frame.f_back.f_back
            descriptor = frame.f_locals["self"]
            if (
                caller.f_code.co_name == stage
                and bound is descriptor.acquired
                and event == "c_return"
            ):
                opened += 1
                wanted = 2 if stage == "_directory" and point in {"before", "after"} else 1
                if opened == wanted:
                    target_descriptor = descriptor
                    if point in {"before", "repeat_boundary", "repeat_clean", "repeat_unlink"}:
                        interrupt()
                    if point == "after":
                        armed = caller
        if code is _Descriptor.close.__code__ and point in {"close", "close_reuse"}:
            descriptor = frame.f_locals["self"]
            if descriptor is target_descriptor and bound is descriptor.closed:
                expected = "c_call" if point == "close" else "c_return"
                if event == expected:
                    if point == "close_reuse":
                        reused = descriptor.number
                        os.dup2(standby, reused)
                    interrupt()
        if code is _Temporary.unlink.__code__ and point == "unlink" and event == "call":
            interrupt()
        if point == "handoff" and func is os.fsync and event == "c_return":
            interrupt()
        if code is _Temporary.replace.__code__ and bound is frame.f_locals["self"].removed:
            if point == "publish" and event == "c_call":
                interrupt()
            if point == "published" and event == "c_return":
                interrupt()
        if point == "exclusive" and func is os.link and event == "c_call":
            interrupt()
        if point == "delete" and func is os.unlink and event == "c_call":
            interrupt()
        if point == "copy" and name == "write" and func is os.write and event == "c_return":
            interrupt()

    def trace(frame, event, arg):
        if frame is armed and event == "line" and not interrupts:
            interrupt()
        if (
            point == "repeat_boundary"
            and interrupts == 1
            and event == "line"
            and frame.f_code is run.__code__
            and frame.f_lineno == cleanup_line
        ):
            interrupt()
        if interrupts == 1 and event == "call":
            if point == "repeat_clean" and frame.f_code is Operation.clean.__code__:
                interrupt()
            if point == "repeat_unlink" and frame.f_code is _Temporary.unlink.__code__:
                interrupt()
        return trace

    sys.settrace(trace)
    sys.setprofile(profile)
    try:
        if operation == "put":
            if point in ("unlink", "exclusive"):
                store.put("exclusive", b"new")
            else:
                store.put("key", b"new", overwrite=True)
        elif operation == "delete":
            store.delete("key")
        elif operation == "put_file":
            store.put_file("key", source, overwrite=True)
        else:
            store.download_to("input", target, overwrite=True)
    except KeyboardInterrupt:
        assert interrupts == (2 if point.startswith("repeat_") else 1)
    else:
        raise AssertionError("did not receive SIGINT")
    finally:
        sys.setprofile(None)
        sys.settrace(None)
        after = set(threading.enumerate())
        stop.set()
        if idle:
            sleeper.join()
        if standby is not None:
            assert reused in open_handles()
            os.close(reused)
            os.close(standby)
    assert threads == after
    assert signal.getsignal(signal.SIGINT) is handler
    assert signal.pthread_sigmask(signal.SIG_SETMASK, mask) == mask | {signal.SIGUSR1}
    assert not list(folder.rglob(".shared-storage-*"))
    assert open_handles() == before
    assert source.read_bytes() == store.get("input") == b"new"
    committed = point == "published" or (stage == "_reader" and point == "close")
    assert store.get("key") == (b"new" if committed else b"old")
    assert target.read_bytes() == b"old"
    if point == "unlink":
        assert store.get("exclusive") == b"new"
    else:
        assert not store.exists("exclusive")
    store.put("key", b"retry", overwrite=True)
    assert store.get("key") == b"retry"


def exhausted_descriptors(folder: Path) -> None:
    store = LocalStorage(folder)
    store.put("key", b"old")
    before = open_handles()
    _, hard = resource.getrlimit(resource.RLIMIT_NOFILE)
    resource.setrlimit(resource.RLIMIT_NOFILE, (min(64, hard) if hard >= 0 else 64, hard))
    filler = []
    open_fd = os.open

    def fill_before_temporary_create(event, args):
        if event != "open" or not str(args[0]).startswith(".shared-storage-"):
            return
        while True:
            try:
                filler.append(open_fd(os.devnull, os.O_RDONLY))
            except OSError as exc:
                assert exc.errno == errno.EMFILE
                return

    sys.addaudithook(fill_before_temporary_create)
    try:
        store.put("key", b"new", overwrite=True)
    except OSError as exc:
        assert exc.errno == errno.EMFILE and filler
    else:
        raise AssertionError("open should have exceeded the FD limit")
    finally:
        for fd in filler:
            os.close(fd)
    assert before == open_handles()
    assert store.get("key") == b"old"
    assert not list(folder.glob(".shared-storage-*"))


def denied_open(folder: Path) -> None:
    store = LocalStorage(folder)
    store.put("key", b"old")
    before = open_handles()
    denied = PermissionError("host rejected temporary file acquisition")
    touched = []

    def audit(event, args):
        if event.startswith("_thread.start") or event in {
            "sys._current_exceptions",
            "sys._current_frames",
        }:
            raise AssertionError("storage attempted thread management")
        if event == "open" and str(args[0]).startswith(".shared-storage-"):
            touched.append(event)
            raise denied

    sys.addaudithook(audit)
    try:
        store.put("key", b"new", overwrite=True)
    except PermissionError as exc:
        assert exc is denied and touched == ["open"]
    else:
        raise AssertionError("host rejection was ignored")
    assert before == open_handles()
    assert store.get("key") == b"old"
    assert not list(folder.glob(".shared-storage-*"))


def audit_stop_iteration(folder: Path, event: str, method: str) -> None:
    store = LocalStorage(folder / "volume")
    store.put("key", b"old")
    store.put("input", b"complete")
    source, output = folder / "source", folder / "output"
    source.write_bytes(b"complete")
    overwrite = event != "os.remove"
    key = "key" if overwrite else "fresh"
    if overwrite:
        output.write_bytes(b"old")
    expected = StopIteration("host refused temporary file operation")
    attempts = []
    active = True
    before = open_handles()

    def reject(name, args):
        if active and name == event and str(args[0]).startswith(".shared-storage-"):
            attempts.append(name)
            raise expected

    sys.addaudithook(reject)
    try:
        if method == "put":
            store.put(key, b"complete", overwrite=overwrite)
        elif method == "put_file":
            store.put_file(key, source, overwrite=overwrite)
        else:
            store.download_to("input", output, overwrite=overwrite)
    except StopIteration as exc:
        assert exc is expected
    else:
        raise AssertionError("file operation returned despite the audit refusal")
    finally:
        active = False
    assert attempts == [event]
    assert open_handles() == before
    assert source.read_bytes() == store.get("input") == b"complete"
    target = output if method == "download_to" else folder / "volume" / key
    assert target.read_bytes() == (b"old" if overwrite else b"complete")
    temporaries = list(folder.rglob(".shared-storage-*"))
    assert len(temporaries) == (0 if overwrite else 1)
    if temporaries:
        assert os.path.samefile(temporaries[0], target)
        temporaries[0].unlink()


def denied_key(folder: Path, method: str, part: str) -> None:
    store = LocalStorage(folder / "volume")
    store.put("group/key", b"old")
    before = open_handles()
    veto = FileNotFoundError(errno.ENOENT, "host refused access")
    attempts = []
    event = "os.remove" if part == "key" else "open"

    def deny(name, args):
        if name == event and args[0] == part:
            attempts.append(name)
            raise veto

    sys.addaudithook(deny)
    try:
        if method == "put":
            store.put("group/key", b"new", overwrite=True)
        else:
            getattr(store, method)("group/key")
    except FileNotFoundError as exc:
        assert exc is veto
    else:
        raise AssertionError("audit veto was treated as a missing entry")
    assert attempts == [event]
    assert before == open_handles()
    assert (folder / "volume/group/key").read_bytes() == b"old"


def denied_cleanup(folder: Path, state: str, error: str) -> None:
    store = LocalStorage(folder)
    store.put("key", b"old")
    before = open_handles()
    attempts = 0
    veto = None
    published = state == "published"
    if not published:
        signal.signal(signal.SIGXFSZ, signal.SIG_IGN)
        resource.setrlimit(resource.RLIMIT_FSIZE, (1, resource.getrlimit(resource.RLIMIT_FSIZE)[1]))

    class ReadOnlyNotes(PermissionError):
        @property
        def __notes__(self):
            return ["host note"]

    class InvalidNotes(PermissionError):
        __notes__ = "host note"

    refusal = {
        "interrupt": KeyboardInterrupt,
        "permission": PermissionError,
        "readonly": ReadOnlyNotes,
        "invalid": InvalidNotes,
    }[error]
    original_cause = RuntimeError("host policy")

    def deny(name, args):
        nonlocal attempts, veto
        if name == "os.remove" and str(args[0]).startswith(".shared-storage-"):
            veto = refusal("host refused cleanup")
            attempts += 1
            raise veto from original_cause

    sys.addaudithook(deny)
    signal.alarm(2)
    try:
        store.put("fresh" if published else "key", b"complete", overwrite=not published)
    except BaseException as exc:
        if published:
            assert exc is veto
        else:
            assert isinstance(exc, OSError) and exc.errno == errno.EFBIG
            assert exc.__cause__ is veto
    else:
        raise AssertionError("cleanup refusal was ignored")
    finally:
        signal.alarm(0)
    assert attempts == (4 if error == "interrupt" else 1)
    if error in {"readonly", "invalid"}:
        assert veto.__notes__ == (["host note"] if error == "readonly" else "host note")
        assert "temporary file may remain" in str(veto.__cause__)
        assert veto.__cause__.__cause__ is original_cause
    else:
        assert "temporary file may remain" in veto.__notes__[-1]
        assert veto.__cause__ is original_cause
    assert open_handles() == before
    assert store.get("key") == b"old"
    (residue,) = folder.glob(".shared-storage-*")
    if published:
        assert store.get("fresh") == b"complete"
        assert residue.samefile(folder / "fresh")
    else:
        assert not store.exists("fresh")
        assert residue.read_bytes() == b"c"


def interrupted_cleanup(folder: Path, boundary: str, published: bool) -> None:
    store = LocalStorage(folder)
    store.put("key", b"old")
    limit = resource.getrlimit(resource.RLIMIT_FSIZE)
    handler = signal.signal(signal.SIGXFSZ, signal.SIG_IGN)
    standby = os.open(os.devnull, os.O_RDWR) if published else None
    if not published:
        resource.setrlimit(resource.RLIMIT_FSIZE, (1, limit[1]))
    before = open_handles()
    lines, first = inspect.getsourcelines(Operation.clean)
    anchor = "if self.interruption is None:" if boundary == "handler" else "continue"
    continuation = first + next(index for index, line in enumerate(lines) if anchor in line)
    unlink_signals = ["unlink", "retry unlink"] if boundary == "after_retry" else ["unlink"]
    signals = []
    reused = None

    def interrupt(point):
        signals.append(point)
        signal.raise_signal(signal.SIGINT)

    def profile(frame, event, func):
        nonlocal reused
        if (
            frame.f_code is _Temporary.unlink.__code__
            and event == "call"
            and len(signals) < len(unlink_signals)
        ):
            interrupt(unlink_signals[len(signals)])
        if (
            published
            and reused is None
            and frame.f_code is _Descriptor.close.__code__
            and frame.f_back.f_code.co_name == "_publish"
            and getattr(func, "__self__", None) is frame.f_locals["self"].closed
            and event == "c_return"
        ):
            reused = frame.f_locals["self"].number
            os.dup2(standby, reused)

    def trace(frame, event, arg):
        if (
            frame.f_code is Operation.clean.__code__
            and event == "line"
            and frame.f_lineno == continuation
        ):
            if signals == unlink_signals:
                interrupt(boundary)
            elif boundary == "after_retry" and signals == ["unlink"]:
                # The first exception disables profiling in this interpreter.
                sys.setprofile(profile)
        return trace

    sys.settrace(trace)
    sys.setprofile(profile)
    try:
        store.put("fresh" if published else "key", b"complete", overwrite=not published)
    except OSError as exc:
        assert not published and exc.errno == errno.EFBIG
    except KeyboardInterrupt:
        assert published
    else:
        raise AssertionError("the operation returned despite a write error or SIGINT")
    finally:
        sys.settrace(None)
        sys.setprofile(None)
        resource.setrlimit(resource.RLIMIT_FSIZE, limit)
        signal.signal(signal.SIGXFSZ, handler)

    assert signals == [*unlink_signals, boundary]
    assert not list(folder.glob(".shared-storage-*"))
    assert store.get("key") == b"old"
    assert store.exists("fresh") is published
    if published:
        assert store.get("fresh") == b"complete"
        assert open_handles() == before | {reused}
        assert os.write(reused, b"safe") == 4
        os.close(reused)
        os.close(standby)
    else:
        assert open_handles() == before


if __name__ == "__main__":
    if sys.argv[2] == "emfile":
        exhausted_descriptors(Path(sys.argv[1]))
    elif sys.argv[2] == "audit":
        denied_open(Path(sys.argv[1]))
    elif sys.argv[2] == "audit_stop_iteration":
        audit_stop_iteration(Path(sys.argv[1]), *sys.argv[3:5])
    elif sys.argv[2] == "denied_key":
        denied_key(Path(sys.argv[1]), *sys.argv[3:5])
    elif sys.argv[2] == "denied_cleanup":
        denied_cleanup(Path(sys.argv[1]), *sys.argv[3:5])
    elif sys.argv[2] == "interrupted_cleanup":
        interrupted_cleanup(Path(sys.argv[1]), sys.argv[3], sys.argv[4] == "published")
    else:
        probe(Path(sys.argv[1]), *sys.argv[2:5], idle=sys.argv[5] == "idle")
