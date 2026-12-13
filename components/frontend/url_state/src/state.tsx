import {
  createContext, type ReactNode, useContext, useLayoutEffect, useMemo, useSyncExternalStore,
} from "react";
import { checkConfig, type Codec, decode, encode, unchanged } from "./codecs";

type Mode = "replace" | "push";
type Listener = () => void;

export interface UrlStateAdapter {
  read(): URL;
  write(url: URL, mode: Mode): void;
  subscribe(notify: Listener): () => void;
}

const browser: UrlStateAdapter = {
  read: () => new URL(window.location.href),
  write(url, mode) {
    const history = window.history;
    if (mode === "push") history.pushState(history.state, "", url.href);
    else history.replaceState(history.state, "", url.href);
  },
  subscribe(notify) {
    window.addEventListener("popstate", notify);
    return () => window.removeEventListener("popstate", notify);
  },
};

function createStore(adapter: UrlStateAdapter) {
  const listeners = new Set<Listener>();
  let disconnect: Listener | undefined;
  let generation = 0;

  function notify() {
    for (const listener of [...listeners]) {
      if (listeners.has(listener)) listener();
    }
  }

  function subscribe(listener: Listener) {
    if (!listeners.size) {
      const current = ++generation;
      try {
        disconnect = adapter.subscribe(() => {
          if (current === generation) notify();
        });
        if (typeof disconnect !== "function") throw new TypeError();
      } catch {
        generation++;
        throw new TypeError("URL subscription failed");
      }
    }
    listeners.add(listener);
    return () => {
      if (!listeners.delete(listener) || listeners.size) return;
      generation++;
      const stop = disconnect;
      disconnect = undefined;
      try {
        stop?.();
      } catch {
        // The subscription is already invalid. Never forward router diagnostics
        // to React or tear down the next adapter's UI.
      }
    };
  }

  function snapshot() {
    try {
      return adapter.read().search;
    } catch {
      return "";
    }
  }

  function update<T>(key: string, codec: Codec<T>, values: string[], mode: Mode) {
    // Never patch a render-time snapshot or mutate a router-owned URL.
    const url = new URL(adapter.read().href);
    if (unchanged(codec, url.searchParams.getAll(key), values)) return;
    url.searchParams.delete(key);
    for (const value of values) url.searchParams.append(key, value);
    adapter.write(url, mode);
    notify();
  }
  return { subscribe, snapshot, update };
}

const defaultStore = createStore(browser);
const Store = createContext(defaultStore);
const serverSnapshot = () => "";

export interface UrlStateProviderProps {
  adapter?: UrlStateAdapter;
  children: ReactNode;
}

export function UrlStateProvider({ adapter = browser, children }: UrlStateProviderProps) {
  const store = useMemo(() => {
    if (typeof adapter?.read !== "function" || typeof adapter.write !== "function" ||
        typeof adapter.subscribe !== "function") {
      throw new TypeError("Invalid URL adapter");
    }
    return adapter === browser ? defaultStore : createStore(adapter);
  }, [adapter]);
  return <Store.Provider value={store}>{children}</Store.Provider>;
}

export function useUrlState<T>(key: string, codec: Codec<T>, fallback: T):
    [T, (value: T, mode?: Mode) => boolean] {
  checkConfig(key, codec, fallback);
  const store = useContext(Store);
  const search = useSyncExternalStore(store.subscribe, store.snapshot, serverSnapshot);
  const value = useMemo(() => decode(codec, new URLSearchParams(search).getAll(key), fallback),
    [codec, search, key, fallback]);

  // Delayed setters follow committed policy changes, never speculative renders.
  // A different key or store gets its own binding and retires the previous one.
  const binding = useMemo<{ current: { codec: Codec<T>; fallback: T } | null }>(
    () => ({ current: null }), [store, key],
  );
  useLayoutEffect(() => {
    binding.current = { codec, fallback };
    return () => { binding.current = null; };
  }, [binding, codec, fallback]);

  function set(next: T, mode: Mode = "replace") {
    const current = binding.current;
    if (!current || (mode !== "replace" && mode !== "push")) return false;
    try {
      const values = encode(current.codec, next, current.fallback);
      store.update(key, current.codec, values, mode);
      return true;
    } catch {
      return false;
    }
  }
  return [value, set];
}
