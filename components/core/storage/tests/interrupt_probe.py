"""Run in a fresh interpreter so real SIGINT never reaches the test runner."""

import os
import signal
import sys
import threading
import time
from contextlib import suppress
from pathlib import Path

from shared_storage import LocalStorage


def open_handles():
    # The subprocess starts with only stdin, stdout and stderr.
    handles = set()
    for fd in range(3, 128):
        with suppress(OSError):
            os.fstat(fd)
            handles.add(fd)
    return handles


def probe(folder: Path, operation: str, point: str, stage: str, idle: bool):
    volume = folder / "volume"
    store = LocalStorage(volume)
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
    sent = False
    opened = 0

    def interrupt():
        nonlocal sent
        sent = True
        os.kill(os.getpid(), signal.SIGINT)
        # Allow delivery on a different, unmasked thread.
        time.sleep(0.02)

    def profile(frame, event, func):
        nonlocal armed, opened
        if sent:
            return
        if point == "close" and event == "c_call" and func is os.close:
            if frame.f_code.co_name == stage:
                interrupt()
        if point == "publish" and event == "c_call" and func is os.replace:
            interrupt()
        if point == "delete" and event == "c_call" and func is os.unlink:
            interrupt()
        if point == "exclusive" and event == "c_call" and func is os.link:
            interrupt()
        if point == "published" and event == "c_return" and func is os.replace:
            interrupt()
        if point == "unlink" and event == "c_call" and func is os.unlink:
            interrupt()
        if point == "handoff" and event == "call" and frame.f_code.co_name == "commit":
            interrupt()
        if (
            point in ("before", "after")
            and event == "c_return"
            and func is os.open
            and frame.f_code.co_name == stage
        ):
            opened += 1
            if opened == (2 if stage == "_directory" else 1):
                if point == "before":
                    # C returned a live descriptor, STORE_FAST has not executed yet.
                    interrupt()
                else:
                    armed = frame

    def trace(frame, event, arg):
        if event == "line" and frame is armed and not sent:
            interrupt()
        return trace

    threading.settrace(trace)
    threading.setprofile(profile)
    original_start = threading.Thread.start

    def interrupted_start(worker):
        # The OS thread exists but its target has not entered yet. The wrapper
        # never returns normally to the caller of Thread.start().
        original_run = worker.run
        delayed = threading.Event()

        def wait_to_run():
            delayed.wait()
            original_run()

        worker.run = wait_to_run
        original_start(worker)
        try:
            interrupt()
        finally:
            delayed.set()

    if point == "startup":
        threading.Thread.start = interrupted_start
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
        assert sent
    else:
        raise AssertionError("did not receive SIGINT")
    finally:
        threading.Thread.start = original_start
        sys.setprofile(None)
        sys.settrace(None)
        threading.setprofile(None)
        threading.settrace(None)
        after = set(threading.enumerate())
        stop.set()
        if idle:
            sleeper.join()
    assert threads == after

    assert signal.getsignal(signal.SIGINT) is handler
    assert signal.pthread_sigmask(signal.SIG_SETMASK, mask) == mask | {signal.SIGUSR1}
    remaining = list(folder.rglob(".shared-storage-*"))
    leaked = open_handles() - before
    assert not remaining and not leaked, (remaining, leaked)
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


if __name__ == "__main__":
    probe(Path(sys.argv[1]), *sys.argv[2:5], idle=sys.argv[5] == "idle")
