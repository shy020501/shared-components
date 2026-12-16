"""Synchronous cache contract for host-provided implementations."""

from dataclasses import dataclass
from typing import Generic, Protocol, TypeVar

T = TypeVar("T")


@dataclass(frozen=True, slots=True)
class CacheHit(Generic[T]):
    """A present value, including None."""

    value: T


class Cache(Protocol[T]):
    """String-keyed cache. The caller owns source reads and consistency."""

    def get(self, key: str, *, bypass: bool = False) -> CacheHit[T] | None:
        """Return a hit or None. Bypass skips lookup without changing the entry."""
        ...

    def set(self, key: str, value: T, *, ttl: float | None = None) -> None:
        """Replace a value. None uses the default TTL in seconds, zero invalidates."""
        ...

    def delete(self, key: str) -> bool:
        """Invalidate a key and report whether it was live."""
        ...

    def clear(self) -> None:
        """Discard all entries."""
        ...

    def expire(self) -> int:
        """Discard expired entries and return the number removed."""
        ...
