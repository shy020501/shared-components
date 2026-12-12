import asyncio
from collections import defaultdict
from contextlib import asynccontextmanager
from math import ceil

from shared_authentication import Attempt


class PrivateFields(dict):
    # Pytest displays fixture and helper arguments on failures even without --showlocals.
    def __repr__(self):
        return "<private fields>"


class PrivateToken(str):
    def __repr__(self):
        return "<private token>"


class Window:
    """Host fixture, serialized for one event loop only."""

    def __init__(self):
        self.now = 0
        self.history = defaultdict(list)
        self.lock = asyncio.Lock()
        self.outage = None

    @asynccontextmanager
    async def attempt(self, identifier, ip, *, window_seconds, identifier_limit, ip_limit):
        async with self.lock:
            if self.outage == "read":
                raise OSError
            delay = 0
            for key, limit in ((identifier, identifier_limit), (ip, ip_limit)):
                history = self.history[key]
                history[:] = [t for t in history if self.now - t < window_seconds]
                if len(history) >= limit:
                    delay = max(delay, ceil(history[0] + window_seconds - self.now))
            result = Attempt(delay)
            yield result
            if self.outage == "write":
                raise OSError
            if result.failed:
                self.history[identifier].append(self.now)
                self.history[ip].append(self.now)
