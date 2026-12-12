"""Exercise native startup and cancellation in a fresh interpreter."""

import gc
import inspect
import signal
import sys
import threading
import weakref
from contextlib import ExitStack
from pathlib import Path
from unittest.mock import patch

from interrupt_probe import open_handles
from shared_storage import LocalStorage, _startup
from shared_storage._operation import Operation


def legacy_publication(folder: Path, point: str) -> None:
    """Publish after the caller observes a missing legacy exit state."""
    store = LocalStorage(folder)
    store.put("key", b"old")
    prepare = threading.Event()
    requested = threading.Event()
    sentinel = _startup._set_sentinel
    commit = Operation.commit
    done = _startup.NativeOwner.is_done
    lines, first = inspect.getsourcelines(done)
    check = first + next(
        index for index, line in enumerate(lines) if "return state is not None" in line
    )

    def delayed_sentinel():
        assert prepare.wait(5)
        return sentinel()

    def observe_request(operation, action):
        wait = operation.release.wait

        def wait_after_request():
            requested.set()
            return wait()

        operation.release.wait = wait_after_request
        return commit(operation, action)

    def trace(frame, event, argument):
        if frame.f_code is done.__code__ and event == "line" and frame.f_lineno == check:
            prepare.set()
            assert requested.wait(5)
        return trace

    with (
        patch.object(_startup, "_set_sentinel", delayed_sentinel),
        patch.object(Operation, "commit", observe_request),
    ):
        sys.settrace(trace)
        try:
            if point == "legacy_put":
                assert store.put("key", b"new", overwrite=True) is None
            else:
                assert store.delete("key") is True
        finally:
            sys.settrace(None)
    assert requested.is_set()
    if point == "legacy_put":
        assert (folder / "key").read_bytes() == b"new"
    else:
        assert not (folder / "key").exists()
    assert not list(folder.glob(".shared-storage-*"))


def failed_legacy_cleanup(folder: Path, point: str) -> None:
    """Keep native cleanup alive beyond the failed bootstrap's last instruction."""
    store = LocalStorage(folder)
    store.put("key", b"old")
    handles = open_handles()
    local = threading.local()
    entered, release, exited = (threading.Event() for _ in range(3))
    error = MemoryError("sentinel preparation failed")
    is_done = _startup._FailedLegacyExit.is_done
    ids = []

    class Cleanup:
        def __del__(self):
            entered.set()
            if release.wait(5):
                exited.set()

    def deny_sentinel():
        ids.append(threading.get_ident())
        local.cleanup = Cleanup()
        raise error

    def deny_proc_entry(observer):
        raise FileNotFoundError("/proc/thread-self")

    def observe_cleanup(observer):
        if not release.is_set():
            assert entered.wait(5)
            assert not is_done(observer)
            release.set()
            return False
        return is_done(observer)

    with ExitStack() as stack:
        if point == "legacy_snapshot":
            stack.enter_context(patch.object(_startup._FailedLegacyExit, "pin", deny_proc_entry))
        stack.enter_context(patch.object(_startup, "_set_sentinel", deny_sentinel))
        stack.enter_context(patch.object(_startup._FailedLegacyExit, "is_done", observe_cleanup))
        try:
            store.put("key", b"new", overwrite=True)
        except MemoryError as exc:
            assert exc is error
            assert exited.is_set()
            assert ids[0] not in sys._current_exceptions()
        else:
            raise AssertionError("native startup failure was not propagated")
        finally:
            release.set()
    assert open_handles() == handles
    assert store.get("key") == b"old"
    assert not list(folder.glob(".shared-storage-*"))


def probe(folder: Path, point: str) -> None:
    class Payload(bytes):
        pass

    class Marker:
        pass

    store = LocalStorage(folder)
    store.put("key", b"old")
    threads = set(threading.enumerate())
    handles = open_handles()
    sent = threading.Event()
    draining = threading.Event()
    native_exited = threading.Event()
    second = False
    entry_rejected = False
    rejected_ids = []
    retained = []
    native_ids = []
    dummy = []
    payloads = []
    rejected = PermissionError("native launch or work entry denied")
    cancelled = KeyboardInterrupt("native launch denied by audit hook")
    original_serve = _startup.NativeOwner._serve
    original_join = _startup.NativeOwner.join
    main_ident = threading.get_ident()

    def interrupt():
        sent.set()
        signal.pthread_kill(main_ident, signal.SIGINT)

    def serve(owner):
        nonlocal second
        native_ids.append(threading.get_ident())
        try:
            if point == "owner_delay":
                interrupt()
                threading.Event().wait(1.25)
            if point in {"after", "second_interrupt", "monitor", "monitor_launch_error"}:
                assert sent.wait(5)
                if point == "second_interrupt":
                    assert draining.wait(5)
                    second = True
                    signal.pthread_kill(main_ident, signal.SIGINT)
                # Exceeds the former one-second deadline.
                threading.Event().wait(1.25)
            if point != "unreported_exit":
                original_serve(owner)
        finally:
            native_exited.set()

    def trace(frame, event, argument):
        if frame.f_code is _startup._launch_args.__code__ and event == point and not sent.is_set():
            retained.append(frame.f_locals["entry"])
            interrupt()
        return trace

    def profile(frame, event, func):
        if sent.is_set() or frame.f_code is not _startup.NativeOwner.start.__code__:
            return
        if getattr(func, "__self__", None) is not frame.f_locals["self"]._receipt:
            return
        expected = "c_call" if point in {"before", "recovery_failure"} else "c_return"
        if event == expected:
            interrupt()

    def observe_drain(owner):
        if sent.is_set():
            draining.set()
        original_join(owner)

    def audit(event, args):
        if (
            event == "_thread.start_joinable_thread"
            and point in {"audit", "audit_error", "audit_interrupt"}
            and not retained
        ):
            retained.append(args)
            assert threading.current_thread() is threading.main_thread()
            if point == "audit_error":
                raise rejected
            if point == "audit_interrupt":
                raise cancelled
            interrupt()
        if event == "sys.settrace" and point == "audit_trace":
            if threading.get_ident() != main_ident:
                raise rejected

    def monitor(code, offset, func, arg):
        if (
            code is _startup.NativeOwner.start.__code__
            and getattr(func, "__name__", "") == "extend"
        ):
            if point == "monitor_launch_error":
                sent.set()
                raise rejected
            interrupt()

    def reject_entry(code, offset):
        nonlocal entry_rejected
        if entry_rejected or threading.get_ident() == main_ident:
            return
        if code is _startup.NativeOwner._entry.__code__ or code.co_name == "own_files":
            entry_rejected = True
            rejected_ids.append(threading.get_ident())
            if point == "monitor_entry_cancel":
                interrupt()
            raise rejected

    def trace_before_work(frame, event, argument):
        if event == "call" and frame.f_code.co_name == "own_files" and not dummy:
            if point == "host_dummy":
                dummy.append(threading.current_thread())
            else:
                raise rejected
        return trace_before_work

    def unavailable(*args):
        raise RuntimeError("restarting the cancelled launch is forbidden")

    def fail_sentinel():
        raise rejected

    def attempt():
        payload = Payload(b"new")
        payload.marker = Marker()
        payloads.append(weakref.ref(payload.marker))
        try:
            store.put("key", payload, overwrite=True)
        except PermissionError as exc:
            assert point in {
                "audit_error",
                "audit_trace",
                "sentinel_error",
                "monitor_entry",
                "monitor_owner",
                "monitor_launch_error",
                "trace_work",
            }
            assert exc is rejected
            exc.__traceback__ = None
        except KeyboardInterrupt as exc:
            if point == "audit_interrupt":
                assert exc is cancelled
                exc.__traceback__ = None
            else:
                assert sent.is_set()
        except RuntimeError as exc:
            assert point == "unreported_exit"
            assert str(exc) == "Storage file owner exited before completing the operation"
        else:
            assert point == "host_dummy", "startup was not interrupted or rejected"

    with ExitStack() as stack:
        stack.enter_context(patch.object(_startup.NativeOwner, "_serve", serve))
        stack.enter_context(patch.object(_startup.NativeOwner, "join", observe_drain))
        if point in {"line", "return"}:
            sys.settrace(trace)
            stack.callback(sys.settrace, None)
        elif point in {"before", "after", "recovery_failure", "second_interrupt"}:
            if point == "recovery_failure":
                original_args = _startup._launch_args

                def launch_args(entry):
                    if sent.is_set():
                        return unavailable, ()
                    return original_args(entry)

                stack.enter_context(patch.object(_startup, "_launch_args", launch_args))
            sys.setprofile(profile)
            stack.callback(sys.setprofile, None)
        elif point in {"audit", "audit_error", "audit_interrupt", "audit_trace"}:
            sys.addaudithook(audit)
        elif point.startswith("monitor"):
            sys.monitoring.use_tool_id(3, "storage-startup-test")
            stack.callback(sys.monitoring.free_tool_id, 3)
            if point in {"monitor", "monitor_launch_error"}:
                sys.monitoring.register_callback(3, sys.monitoring.events.C_RETURN, monitor)
                sys.monitoring.set_events(3, sys.monitoring.events.CALL)
            else:
                event = (
                    sys.monitoring.events.PY_START
                    if point == "monitor_owner"
                    else sys.monitoring.events.PY_RESUME
                )
                sys.monitoring.register_callback(3, event, reject_entry)
                sys.monitoring.set_events(3, event)
            stack.callback(sys.monitoring.set_events, 3, 0)
        elif point == "sentinel_error":
            stack.enter_context(patch.object(_startup, "_set_sentinel", fail_sentinel))
        if point in {"audit_trace", "trace_work", "host_dummy"}:
            threading.settrace(trace_before_work)
            stack.callback(threading.settrace, None)
        attempt()

    if point == "host_dummy" and sys.version_info < (3, 13):
        assert len(dummy) == 1 and set(threading.enumerate()) - threads == set(dummy)
    else:
        assert threads == set(threading.enumerate())
    if point in {
        "after",
        "second_interrupt",
        "monitor",
        "monitor_launch_error",
        "owner_delay",
        "monitor_owner",
        "audit_trace",
        "trace_work",
        "host_dummy",
        "unreported_exit",
    }:
        assert len(native_ids) == 1 and native_exited.is_set()
        assert native_ids[0] not in sys._current_frames()
    else:
        assert not native_ids
    if point == "second_interrupt":
        assert second
    if point in {"monitor_entry", "monitor_entry_cancel", "monitor_owner"}:
        assert entry_rejected and rejected_ids[0] not in sys._current_frames()
    assert open_handles() == handles
    assert not list(folder.glob(".shared-storage-*"))
    assert store.get("key") == (b"new" if point == "host_dummy" else b"old")
    gc.collect()
    assert payloads[0]() is None
    if point in {"line", "return", "audit", "audit_error", "audit_interrupt"}:
        assert len(retained) == 1


if __name__ == "__main__":
    folder, point = Path(sys.argv[1]), sys.argv[2]
    if point in {"legacy_put", "legacy_delete"}:
        legacy_publication(folder, point)
    elif point in {"legacy_cleanup", "legacy_snapshot"}:
        failed_legacy_cleanup(folder, point)
    else:
        probe(folder, point)
