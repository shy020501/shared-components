"""Exercise native startup and cancellation in a fresh interpreter."""

import gc
import os
import signal
import sys
import threading
import weakref
from contextlib import ExitStack
from pathlib import Path
from unittest.mock import patch

from interrupt_probe import open_handles
from shared_storage import LocalStorage, _startup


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
    coordinator_exited = threading.Event()
    owner_exited = threading.Event()
    second = False
    entry_rejected = False
    retained = []
    coordinators = []
    owners = []
    payloads = []
    rejected = PermissionError("native launch denied")
    bootstrap = threading.Thread._bootstrap_inner
    original_serve = _startup.Startup._serve
    original_join = _startup.Startup.join
    original_start = threading.Thread.start
    main_ident = threading.get_ident()

    def interrupt():
        sent.set()
        signal.raise_signal(signal.SIGINT)

    def delayed_coordinator(startup):
        nonlocal second
        coordinators.append(threading.get_ident())
        try:
            if point in {"after", "second_interrupt", "monitor"}:
                assert sent.wait(5)
                if point == "second_interrupt":
                    assert draining.wait(5)
                    second = True
                    signal.pthread_kill(main_ident, signal.SIGINT)
                # This exceeds the previous implementation's one-second limit.
                threading.Event().wait(1.25)
            original_serve(startup)
        finally:
            coordinator_exited.set()

    def delayed_registration(worker):
        try:
            if point == "managed_after":
                # pthread creation has succeeded; ident and registration are pending.
                os.kill(os.getpid(), signal.SIGINT)
                sent.set()
                threading.Event().wait(1.25)
            bootstrap(worker)
        finally:
            owner_exited.set()

    def start(worker):
        owners.append(worker)
        if point == "recovery_failure":
            raise RuntimeError("no native thread available during cancellation")
        return original_start(worker)

    def trace(frame, event, argument):
        if frame.f_code is _startup._launch_args.__code__ and event == point and not sent.is_set():
            retained.append(frame.f_locals["entry"])
            interrupt()
        return trace

    def profile(frame, event, func):
        if sent.is_set() or frame.f_code is not _startup.Startup.start.__code__:
            return
        if getattr(func, "__self__", None) is not frame.f_locals["self"]._receipt:
            return
        expected = "c_call" if point in {"before", "recovery_failure"} else "c_return"
        if event == expected:
            interrupt()

    def observe_drain(startup):
        if sent.is_set():
            draining.set()
        original_join(startup)

    def audit(event, args):
        if event == "_thread.start_joinable_thread" and not retained:
            retained.append(args)
            assert threading.current_thread() is threading.main_thread()
            if point == "audit_error":
                raise rejected
            interrupt()

    def monitor(code, offset, func, arg):
        if code is _startup.Startup.start.__code__ and getattr(func, "__name__", "") == "extend":
            interrupt()

    def reject_entry(code, offset):
        nonlocal entry_rejected
        if entry_rejected or threading.get_ident() == main_ident:
            return
        coordinator = code is _startup.Startup._coordinate.__code__
        owner = code.co_name == "own_files"
        if (point == "monitor_coordinator" and coordinator) or (point == "monitor_owner" and owner):
            entry_rejected = True
            raise rejected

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
                "sentinel_error",
                "monitor_coordinator",
                "monitor_owner",
            }
            assert exc is rejected
            exc.__traceback__ = None
        except KeyboardInterrupt:
            assert sent.is_set()
        else:
            raise AssertionError("startup was not interrupted or rejected")

    with ExitStack() as stack:
        stack.enter_context(patch.object(_startup.Startup, "_serve", delayed_coordinator))
        stack.enter_context(patch.object(_startup.Startup, "join", observe_drain))
        stack.enter_context(
            patch.object(threading.Thread, "_bootstrap_inner", delayed_registration)
        )
        stack.enter_context(patch.object(threading.Thread, "start", start))
        if point in {"line", "return"}:
            sys.settrace(trace)
            stack.callback(sys.settrace, None)
        elif point in {"before", "after", "recovery_failure", "second_interrupt"}:
            sys.setprofile(profile)
            stack.callback(sys.setprofile, None)
        elif point in {"audit", "audit_error"}:
            sys.addaudithook(audit)
        elif point.startswith("monitor"):
            sys.monitoring.use_tool_id(3, "storage-startup-test")
            stack.callback(sys.monitoring.free_tool_id, 3)
            if point == "monitor":
                sys.monitoring.register_callback(3, sys.monitoring.events.C_RETURN, monitor)
                sys.monitoring.set_events(3, sys.monitoring.events.CALL)
            else:
                sys.monitoring.register_callback(3, sys.monitoring.events.PY_RESUME, reject_entry)
                sys.monitoring.set_events(3, sys.monitoring.events.PY_RESUME)
            stack.callback(sys.monitoring.set_events, 3, 0)
        elif point == "sentinel_error":
            stack.enter_context(patch.object(_startup, "_set_sentinel", fail_sentinel))
        attempt()

    assert threads == set(threading.enumerate())
    if point in {
        "after",
        "second_interrupt",
        "monitor",
        "managed_after",
        "sentinel_error",
        "monitor_owner",
    }:
        assert len(coordinators) == 1 and coordinator_exited.is_set()
    else:
        assert not coordinators
    if point in {"managed_after", "monitor_owner"}:
        assert len(owners) == 1 and owner_exited.is_set() and not owners[0].is_alive()
    else:
        assert not owners
    if point == "second_interrupt":
        assert second
    if point in {"monitor_coordinator", "monitor_owner"}:
        assert entry_rejected
    assert open_handles() == handles
    assert not list(folder.glob(".shared-storage-*"))
    assert store.get("key") == b"old"
    gc.collect()
    assert payloads[0]() is None
    if point in {"line", "return", "audit", "audit_error"}:
        assert len(retained) == 1


if __name__ == "__main__":
    probe(Path(sys.argv[1]), sys.argv[2])
