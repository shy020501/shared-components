"""Cache contracts and a bounded, process-local implementation."""

from ._contract import Cache, CacheHit
from ._memory import MemoryCache

__all__ = ["Cache", "CacheHit", "MemoryCache"]
