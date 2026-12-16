import gc
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from time import sleep
from weakref import ref

import pytest
from shared_cache_manager import Cache, CacheHit, MemoryCache


class Clock:
    now = 10.0

    def __call__(self) -> float:
        return self.now


def test_missing_empty_values_and_invalidation():
    cache: Cache[object] = MemoryCache()
    assert cache.get("") is None
    for value in (None, False, 0, "", [], {}):
        cache.set("", value)
        hit = cache.get("")
        assert hit is not None and hit.value is value
    assert cache.delete("")
    assert not cache.delete("")
    assert cache.get("") is None
    cache.set("one", 1)
    cache.set("two", 2)
    cache.clear()
    assert cache.get("one") is cache.get("two") is None


def test_bypass_does_not_read_remove_or_promote():
    cache = MemoryCache(max_items=2)
    cache.set("a", 1)
    assert cache.get("a", bypass=True) is None
    assert cache.get("a") == CacheHit(1)
    cache.set("b", 2)
    assert cache.get("a", bypass=True) is None
    cache.set("c", 3)
    assert cache.get("a") is None
    assert cache.get("b") == CacheHit(2)


def test_read_and_replacement_update_lru_order():
    cache = MemoryCache(max_items=2)
    cache.set("a", 1)
    cache.set("b", 2)
    assert cache.get("a") == CacheHit(1)
    cache.set("c", 3)
    assert cache.get("b") is None
    cache.set("a", 4)
    cache.set("d", 5)
    assert cache.get("c") is None
    assert cache.get("a") == CacheHit(4)
    assert cache.get("d") == CacheHit(5)


def test_default_capacity_and_no_expiry():
    clock = Clock()
    cache = MemoryCache(clock=clock)
    for i in range(257):
        cache.set(str(i), i)
    clock.now += 1_000_000
    assert cache.get("0") is None
    assert all(cache.get(str(i)) == CacheHit(i) for i in range(1, 257))


def test_ttl_boundary_and_replacement_reset_without_sliding():
    clock = Clock()
    cache = MemoryCache(default_ttl=2, clock=clock)
    cache.set("default", 1)
    cache.set("short", 2, ttl=0.5)
    cache.set("replace", 3, ttl=0.5)
    clock.now += 0.25
    assert cache.get("short") == CacheHit(2)
    cache.set("replace", 4, ttl=None)
    clock.now += 0.25
    assert cache.get("short") is None
    assert cache.expire() == 0
    clock.now += 1.5
    assert not cache.delete("default")
    assert cache.get("replace") == CacheHit(4)
    clock.now += 0.25
    assert cache.expire() == 1
    assert cache.get("replace") is None


def test_zero_ttl_invalidates_without_evicting_other_keys():
    cache = MemoryCache(max_items=1, default_ttl=0, clock=Clock())
    cache.set("a", 1, ttl=60)
    cache.set("b", 2)
    cache.set("tiny", 3, ttl=1e-300)
    assert cache.get("b") is None
    assert cache.get("a") == CacheHit(1)
    cache.set("a", 3, ttl=0)
    assert cache.get("a") is None


def test_full_cache_reclaims_expired_entries_before_live_lru():
    clock = Clock()
    cache = MemoryCache(max_items=3, clock=clock)
    cache.set("live", 1)
    cache.set("old", 2, ttl=1)
    cache.set("recent", 3, ttl=1)
    clock.now += 1
    cache.set("new", 4)
    assert cache.expire() == 0
    assert cache.get("live") == CacheHit(1)
    assert cache.get("new") == CacheHit(4)


def test_invalid_inputs_do_not_replace_values():
    with pytest.raises(ValueError):
        MemoryCache(max_items=0)
    with pytest.raises(TypeError):
        MemoryCache(max_items=True)
    with pytest.raises(TypeError):
        MemoryCache(clock=None)
    cache = MemoryCache()
    cache.set("a", 1)
    for invalid in (-1, float("inf"), float("nan"), 10**400):
        with pytest.raises(ValueError):
            MemoryCache(default_ttl=invalid)
        with pytest.raises(ValueError):
            cache.set("a", 2, ttl=invalid)
    with pytest.raises(TypeError):
        cache.set("a", 2, ttl=False)
    with pytest.raises(TypeError):
        cache.get("a", bypass=1)
    with pytest.raises(TypeError):
        cache.delete(1)
    assert cache.get("a") == CacheHit(1)


def test_clock_failure_precedes_mutation():
    clock = Clock()
    cache = MemoryCache(clock=clock)
    cache.set("a", 1)
    clock.now = float("nan")
    with pytest.raises(ValueError):
        cache.set("a", 2)
    with pytest.raises(ValueError):
        cache.delete("a")
    assert cache.get("a", bypass=True) is None
    clock.now = 11
    assert cache.get("a") == CacheHit(1)


class Payload:
    pass


def test_discarded_values_are_released_while_cache_is_alive():
    clock = Clock()
    cache = MemoryCache(max_items=1, clock=clock)
    refs = []
    for _ in range(100):
        for key in ("a", "a", "b"):
            value = Payload()
            refs.append(ref(value))
            cache.set(key, value, ttl=1)
        del value
        clock.now += 1
        assert cache.expire() == 1
    gc.collect()
    assert not any(item() for item in refs)


def test_concurrent_access_and_capacity():
    def yield_clock():
        sleep(0)  # Allow a context switch inside cache operations.
        return 10.0

    cache = MemoryCache(max_items=8, default_ttl=1, clock=yield_clock)
    start = Barrier(4, timeout=10)

    def worker(index):
        for i in range(100):
            if i % 10 == 0:
                start.wait()
            key = f"{index}/{i}"
            cache.set(key, i)
            cache.set("shared", index)
            hit = cache.get("shared")
            assert hit is None or hit.value in range(4)
            if i % 2 == 0:
                cache.delete("shared")
            cache.expire()

    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(worker, range(4)))
    keys = [f"{index}/{i}" for index in range(4) for i in range(100)]
    assert sum(cache.get(key) is not None for key in [*keys, "shared"]) == 8
