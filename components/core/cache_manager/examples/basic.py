"""The host decides when to read the source and cache negative lookups."""

from shared_cache_manager import Cache, MemoryCache


def lookup(
    cache: Cache[str | None], names: dict[str, str], key: str, *, refresh: bool = False
) -> str | None:
    hit = cache.get(key, bypass=refresh)
    if hit is not None:
        return hit.value
    value = names.get(key)
    cache.set(key, value, ttl=5 if value is None else 60)
    return value


def main() -> None:
    now = 0.0
    cache = MemoryCache[str | None](max_items=16, clock=lambda: now)
    names: dict[str, str] = {}
    assert lookup(cache, names, "42") is None
    names["42"] = "Ada"
    assert lookup(cache, names, "42") is None
    now += 5
    assert cache.expire() == 1
    assert lookup(cache, names, "42") == "Ada"
    names["42"] = "Grace"
    assert lookup(cache, names, "42", refresh=True) == "Grace"
    assert cache.delete("42")
    cache.clear()
    print("Cache Manager OK")


if __name__ == "__main__":
    main()
