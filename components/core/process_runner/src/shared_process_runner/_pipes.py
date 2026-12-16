"""Read one bounded chunk per ready pipe so neither stream can starve."""

import os
import selectors
import time
from collections.abc import Iterator
from typing import BinaryIO

_CHUNK = 64 * 1024

if os.name == "nt":
    import ctypes
    import msvcrt
    from ctypes import wintypes

    # Windows selectors only handle sockets. Peek before each synchronous
    # read so an inherited write handle cannot block the runner indefinitely.
    _peek = ctypes.WinDLL("kernel32", use_last_error=True).PeekNamedPipe
    _peek.argtypes = [
        wintypes.HANDLE,
        wintypes.LPVOID,
        wintypes.DWORD,
        wintypes.LPDWORD,
        wintypes.LPDWORD,
        wintypes.LPDWORD,
    ]
    _peek.restype = wintypes.BOOL

    def _ready(pipes: dict[str, BinaryIO]) -> Iterator[str]:
        for name, pipe in pipes.items():
            available = wintypes.DWORD()
            handle = msvcrt.get_osfhandle(pipe.fileno())
            if not _peek(handle, None, 0, None, ctypes.byref(available), None):
                error = ctypes.get_last_error()
                if error != 109:  # ERROR_BROKEN_PIPE is EOF
                    raise ctypes.WinError(error)
                yield name
            elif available.value:
                yield name


class Pipes:
    def __init__(self, stdout: BinaryIO, stderr: BinaryIO):
        self.streams = {"stdout": stdout, "stderr": stderr}
        self.selector = selectors.DefaultSelector()

    def __enter__(self):
        try:
            if os.name != "nt":
                for name, pipe in self.streams.items():
                    self.selector.register(pipe, selectors.EVENT_READ, name)
        except BaseException:
            self.selector.close()
            raise
        return self

    def __exit__(self, *exc):
        self.selector.close()

    def read(self, wait: float) -> Iterator[tuple[str, bytes]]:
        if not self.streams:
            time.sleep(wait)
            return
        if os.name == "nt":
            ready = list(_ready(self.streams))
            if not ready:
                time.sleep(wait)
        else:
            ready = [key.data for key, _ in self.selector.select(wait)]
        for name in ready:
            pipe = self.streams[name]
            data = os.read(pipe.fileno(), _CHUNK)
            if data:
                yield name, data
            else:
                if os.name != "nt":
                    self.selector.unregister(pipe)
                del self.streams[name]
