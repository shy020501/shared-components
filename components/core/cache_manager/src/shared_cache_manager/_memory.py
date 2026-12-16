"""Bounded LRU cache with lazy expiration."""

from collections import OrderedDict
from collections.abc import Callable
from dataclasses import dataclass
from math import inf, isfinite
from threading import Lock
from time import monotonic
from typing import Generic, TypeVar

from ._contract import CacheHit

T = TypeVar("T")


def _seconds(value: float) -> float:
    if type(value) not in (int, float):
        raise TypeError("expected seconds as an int or float")
    try:
        seconds = float(value)
    except OverflowError as exc:
        raise ValueError("seconds must be finite") from exc
    if not isfinite(seconds):
        raise ValueError("seconds must be finite")
    return seconds


def _ttl(value: float) -> float:
    seconds = _seconds(value)
    if seconds < 0:
        raise ValueError("ttl must be non-negative")
    return seconds


def _check_key(key: str) -> None:
    if type(key) is not str:
        raise TypeError("key must be a string")


@dataclass(slots=True)
class _Entry(Generic[T]):
    value: T
    deadline: float


class MemoryCache(Generic[T]):
    """Serialize each operation on one instance. Reads never extend TTL."""

    def __init__(
        self,
        *,
        max_items: int = 256,
        default_ttl: float | None = None,
        clock: Callable[[], float] = monotonic,
    ) -> None:
        if type(max_items) is not int:
            raise TypeError("max_items must be an integer")
        if max_items < 1:
            raise ValueError("max_items must be positive")
        if not callable(clock):
            raise TypeError("clock must be callable")
        self._max_items = max_items
        self._default_ttl = None if default_ttl is None else _ttl(default_ttl)
        self._clock = clock
        self._lock = Lock()
        self._entries: OrderedDict[str, _Entry[T]] = OrderedDict()

    def get(self, key: str, *, bypass: bool = False) -> CacheHit[T] | None:
        _check_key(key)
        if type(bypass) is not bool:
            raise TypeError("bypass must be a boolean")
        if bypass:
            return None
        with self._lock:
            entry = self._entries.get(key)
            if entry is None:
                return None
            if entry.deadline <= _seconds(self._clock()):
                del self._entries[key]
                return None
            self._entries.move_to_end(key)
            return CacheHit(entry.value)

    def set(self, key: str, value: T, *, ttl: float | None = None) -> None:
        _check_key(key)
        duration = self._default_ttl if ttl is None else _ttl(ttl)
        # Hold discarded values until unlock so their finalizers can call the cache.
        with self._lock:
            if duration == 0:
                _old = self._entries.pop(key, None)
                return
            now = _seconds(self._clock())
            deadline = inf if duration is None else _seconds(now + duration)
            _old = self._entries.pop(key, None)
            if deadline <= now:  # TTL shorter than the clock reading's float precision.
                return
            if len(self._entries) == self._max_items:
                _expired = self._expire(now)
                if not _expired:
                    _evicted = self._entries.popitem(last=False)
            self._entries[key] = _Entry(value, deadline)

    def delete(self, key: str) -> bool:
        _check_key(key)
        with self._lock:
            entry = self._entries.get(key)
            if entry is None:
                return False
            now = _seconds(self._clock())
            del self._entries[key]
            return entry.deadline > now

    def clear(self) -> None:
        with self._lock:
            _old = self._entries
            self._entries = OrderedDict()

    def expire(self) -> int:
        with self._lock:
            expired = self._expire(_seconds(self._clock()))
        return len(expired)

    def _expire(self, now: float) -> list[_Entry[T]]:
        keys = [key for key, entry in self._entries.items() if entry.deadline <= now]
        return [self._entries.pop(key) for key in keys]
