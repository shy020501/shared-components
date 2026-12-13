"""Synchronous JSON logging with per-instance outputs and key-based redaction."""

from __future__ import annotations

import json
import logging
import os
import stat
import sys
from collections.abc import Iterable, Mapping
from contextlib import ExitStack
from datetime import datetime, timezone
from pathlib import Path
from threading import Lock
from typing import BinaryIO, TextIO

__all__ = ["Logger", "create_logger"]

_LEVELS = {
    "DEBUG": logging.DEBUG,
    "INFO": logging.INFO,
    "WARNING": logging.WARNING,
    "ERROR": logging.ERROR,
    "CRITICAL": logging.CRITICAL,
}
_DEFAULT_KEYS = frozenset({"password", "token", "authorization", "cookie"})


def _level(value: str | int) -> tuple[str, int]:
    if isinstance(value, str):
        value = value.upper()
    elif not isinstance(value, int):
        raise TypeError("expected a level name or integer")
    for name, number in _LEVELS.items():
        if value == name or value == number:
            return name, number
    raise ValueError("unsupported log level")


def _redact(value: object, keys: frozenset[str]) -> object:
    if isinstance(value, Mapping):
        result = {}
        for key, item in value.items():
            if not isinstance(key, str):
                raise TypeError("field keys must be strings")
            result[key] = "***" if str.casefold(key) in keys else _redact(item, keys)
        return result
    if isinstance(value, (list, tuple)):
        return [_redact(item, keys) for item in value]
    return value


class _LineHandler(logging.Handler):
    """Propagate write errors without logging's stderr fallback or record dump."""

    def __init__(self, stream: TextIO) -> None:
        super().__init__()
        self._stream = stream

    def emit(self, record: logging.LogRecord) -> None:
        line = record.getMessage() + "\n"
        if self._stream.write(line) != len(line):
            raise OSError("incomplete log write")
        self._stream.flush()


class _FileLineHandler(logging.Handler):
    """Keep the last existing record separate, including after an interrupted write."""

    def __init__(self, output: BinaryIO) -> None:
        super().__init__()
        self._output = output

    def emit(self, record: logging.LogRecord) -> None:
        output = self._output
        line = (record.getMessage() + "\n").encode("utf-8")
        # Inspect only the last byte. A filtered or unserializable event never gets here.
        if output.seek(0, os.SEEK_END):
            output.seek(-1, os.SEEK_END)
            last = output.read(1)
            if not last:
                raise OSError("cannot read log file boundary")
            if last != b"\n":
                line = b"\n" + line
        if output.write(line) != len(line):
            raise OSError("incomplete log write")
        output.flush()


class Logger:
    """Independent logger. Close it after the last event, even on failure."""

    def __init__(
        self,
        name: str,
        *,
        level: str | int = "INFO",
        stream: TextIO | None = None,
        file: str | Path | None = None,
        redact_keys: Iterable[str] = (),
    ) -> None:
        if not isinstance(name, str):
            raise TypeError("name must be a string")
        if not name.strip():
            raise ValueError("empty logger name")
        if isinstance(redact_keys, str):
            redact_keys = (redact_keys,)
        keys = set(_DEFAULT_KEYS)
        for key in redact_keys:
            if not isinstance(key, str):
                raise TypeError("redaction keys must be strings")
            keys.add(str.casefold(key))
        self._keys = frozenset(keys)
        self._lock = Lock()
        self._closed = False
        # A named registry logger would share handlers with the host and other instances.
        self._logger = logging.Logger(name, _level(level)[1])
        self._logger.propagate = False
        with ExitStack() as resources:
            if stream is not None or file is None:
                if stream is None:
                    stream = sys.stderr
                if not callable(getattr(stream, "write", None)) or not callable(
                    getattr(stream, "flush", None)
                ):
                    raise TypeError("expected a text stream")
                self._attach(_LineHandler(stream), resources)
            if file is not None:
                output = resources.enter_context(Path(file).open("a+b", buffering=0))
                if not stat.S_ISREG(os.fstat(output.fileno()).st_mode):
                    raise OSError("expected a regular log file")
                self._attach(_FileLineHandler(output), resources)
            self._resources = resources.pop_all()

    def _attach(self, handler: logging.Handler, resources: ExitStack) -> None:
        resources.callback(handler.close)
        self._logger.addHandler(handler)
        resources.callback(self._logger.removeHandler, handler)

    def log(self, level: str | int, event: str, **fields: object) -> None:
        """Write one JSON line per output for events at or above the threshold."""
        with self._lock:
            if self._closed:
                raise RuntimeError("logger is closed")
            label, number = _level(level)
            if number < self._logger.level:
                return
            if not isinstance(event, str):
                raise TypeError("event must be a string")
            try:
                data = {
                    "timestamp": datetime.now(timezone.utc).isoformat(),
                    "level": label,
                    "name": self._logger.name,
                    "event": event,
                    "fields": _redact(fields, self._keys),
                }
                line = json.dumps(data, allow_nan=False, separators=(",", ":"))
            except RecursionError:
                raise ValueError("cyclic or deeply nested fields") from None
            record = logging.LogRecord(self._logger.name, number, "", 0, line, (), None)
            self._logger.handle(record)

    def close(self) -> None:
        """Detach handlers and close only the file opened by this logger."""
        with self._lock:
            if not self._closed:
                self._closed = True
                self._resources.close()


def create_logger(
    name: str,
    *,
    level: str | int = "INFO",
    stream: TextIO | None = None,
    file: str | Path | None = None,
    redact_keys: Iterable[str] = (),
) -> Logger:
    """Log to stderr by default. Extra redaction keys extend the built-in set."""
    return Logger(name, level=level, stream=stream, file=file, redact_keys=redact_keys)
