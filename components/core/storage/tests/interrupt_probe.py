"""Run in a fresh interpreter so real SIGINT never reaches the test runner."""

import os
import signal
import sys
from contextlib import suppress
from pathlib import Path

from shared_storage import LocalStorage


def open_handles():
    # This single-threaded subprocess starts with only stdin, stdout and stderr.
    handles = set()
    for fd in range(3, 128):
        with suppress(OSError):
            os.fstat(fd)
            handles.add(fd)
    return handles


def probe(folder: Path, operation: str, point: str, stage: str):
    volume = folder / "volume"
    store = LocalStorage(volume)
    store.put("key", b"old")
    store.put("input", b"new")
    source, target = folder / "input", folder / "output"
    source.write_bytes(b"new")
    target.write_bytes(b"old")
    handler = signal.getsignal(signal.SIGINT)
    mask = signal.pthread_sigmask(signal.SIG_BLOCK, {signal.SIGUSR1})
    before = open_handles()
    armed = None
    sent = False
    opened = 0

    def interrupt():
        nonlocal sent
        sent = True
        os.kill(os.getpid(), signal.SIGINT)

    def profile(frame, event, func):
        nonlocal armed, opened
        if event == "c_return" and func is os.open and frame.f_code.co_name == stage:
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

    sys.settrace(trace)
    sys.setprofile(profile)
    try:
        if operation == "put":
            store.put("key", b"new", overwrite=True)
        elif operation == "put_file":
            store.put_file("key", source, overwrite=True)
        else:
            store.download_to("input", target, overwrite=True)
    except KeyboardInterrupt:
        assert sent
    else:
        raise AssertionError("did not receive SIGINT")
    finally:
        sys.setprofile(None)
        sys.settrace(None)

    assert signal.getsignal(signal.SIGINT) is handler
    assert signal.pthread_sigmask(signal.SIG_SETMASK, mask) == mask | {signal.SIGUSR1}
    remaining = list(folder.rglob(".shared-storage-*"))
    leaked = open_handles() - before
    assert not remaining and not leaked, (remaining, leaked)
    assert store.get("key") == target.read_bytes() == b"old"
    store.put("key", b"retry", overwrite=True)
    assert store.get("key") == b"retry"


if __name__ == "__main__":
    probe(Path(sys.argv[1]), *sys.argv[2:])
