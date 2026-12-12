"""Isolated native thread startup races, including CPython's pre-registration window."""

import gc
import os
import signal
import sys
import threading
import weakref
from pathlib import Path
from unittest.mock import patch

from shared_storage import LocalStorage


def probe(folder: Path, point: str) -> None:
    store = LocalStorage(folder)
    store.put("key", b"old")
    original = weakref.ref(store)
    threads = set(threading.enumerate())
    primitive = (
        "_start_joinable_thread"
        if hasattr(threading, "_start_joinable_thread")
        else "_start_new_thread"
    )
    native = getattr(threading, primitive)
    bootstrap = threading.Thread._bootstrap_inner
    sent = threading.Event()
    finished = threading.Event()
    starts = 0

    def delayed_registration(worker):
        nonlocal starts
        starts += 1
        if point == "after":
            assert sent.wait(5)
            # Longer than the former one-second deadline, before ident is set.
            threading.Event().wait(1.25)
        try:
            bootstrap(worker)
        finally:
            finished.set()

    def unavailable(*args, **kwargs):
        raise RuntimeError("no native thread available")

    def profile(frame, event, func):
        if sent.is_set() or func is not native:
            return
        expected = "c_return" if point == "after" else "c_call"
        if event != expected:
            return
        if point == "recovery_failure":
            setattr(threading, primitive, unavailable)
        sent.set()
        os.kill(os.getpid(), signal.SIGINT)

    with (
        patch.object(threading.Thread, "_bootstrap_inner", delayed_registration),
        patch.object(threading, primitive, native),
    ):
        sys.setprofile(profile)
        try:
            store.put("key", b"new", overwrite=True)
        except KeyboardInterrupt:
            assert sent.is_set()
        else:
            raise AssertionError("SIGINT was not delivered")
        finally:
            sys.setprofile(None)

    assert threads == set(threading.enumerate())
    if point == "after":
        assert finished.is_set() and starts == 1
    if point == "recovery_failure":
        assert starts == 0
    assert not list(folder.glob(".shared-storage-*"))
    assert store.get("key") == b"old"
    del store
    gc.collect()
    assert original() is None


if __name__ == "__main__":
    probe(Path(sys.argv[1]), sys.argv[2])
