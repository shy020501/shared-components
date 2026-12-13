import { StrictMode } from "react";
import { renderToString } from "react-dom/server";
import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import {
  numberCodec, stringCodec, type UrlStateAdapter, UrlStateProvider, useUrlState,
} from "@shared-components/url-state";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  history.replaceState(null, "", "/");
});

function Count() {
  const [page, set] = useUrlState("page", numberCodec, 1);
  return <button onClick={() => set(page + 1, "push")}>{page}</button>;
}

it("hydrates the fallback against the shared URL without rewriting it", () => {
  history.replaceState(null, "", "?page=7");
  const write = vi.spyOn(history, "replaceState");
  const container = document.createElement("div");
  container.innerHTML = renderToString(<Count />);
  expect(container.textContent).toBe("1");
  const original = container.firstChild;
  render(<Count />, { container, hydrate: true });
  expect(container.textContent).toBe("7");
  expect(container.firstChild).toBe(original);
  expect(write).not.toHaveBeenCalled();
});

it("shares one default listener across strict mounts, providers and independent widgets", async () => {
  const user = userEvent.setup();
  const add = vi.spyOn(window, "addEventListener");
  const remove = vi.spyOn(window, "removeEventListener");
  const calls = (items: unknown[][]) => items.filter(([event]) => event === "popstate").length;
  const count = () => calls(add.mock.calls) - calls(remove.mock.calls);
  for (let i = 0; i < 3; i++) {
    const view = render(<StrictMode><Count /><UrlStateProvider><Count /></UrlStateProvider></StrictMode>);
    expect(count()).toBe(1);
    const [a, b] = screen.getAllByRole("button");
    await user.click(a);
    expect(b.textContent).toBe(String(i + 2));
    expect(a).toBe(document.activeElement);
    view.unmount();
    expect(count()).toBe(0);
  }
});

it("patches the latest location, last writer wins and same values never push again", () => {
  const first = renderHook(() => useUrlState("page", numberCodec, 1));
  const second = renderHook(() => useUrlState("tag", stringCodec, ""));
  const mirror = renderHook(() => useUrlState("page", numberCodec, 1));
  history.replaceState({ scroll: 30 }, "", "/cards?x=a&x=b&x=#list");
  const push = vi.spyOn(history, "pushState");
  const replace = vi.spyOn(history, "replaceState");
  act(() => {
    first.result.current[1](2, "push");
    second.result.current[1]("all");
    mirror.result.current[1](3);
    expect(first.result.current[1](3, "push")).toBe(true);
  });
  expect(first.result.current[0]).toBe(3);
  expect(mirror.result.current[0]).toBe(3);
  expect(second.result.current[0]).toBe("all");
  expect(location.pathname + location.search + location.hash).toBe("/cards?x=a&x=b&x=&tag=all&page=3#list");
  expect(history.state).toEqual({ scroll: 30 });
  expect(push).toHaveBeenCalledTimes(1);
  expect(replace).toHaveBeenCalledTimes(2);
});

it("returns false when history throws and when the key or mount has expired", () => {
  const hook = renderHook(key => useUrlState(key, numberCodec, 1), { initialProps: "n" });
  const old = hook.result.current[1];
  for (const name of ["pushState", "replaceState"] as const) {
    vi.spyOn(history, name).mockImplementationOnce(() => { throw new DOMException(); });
    expect(old(2, name === "pushState" ? "push" : "replace")).toBe(false);
  }
  hook.rerender("new");
  expect(old(3)).toBe(false);
  hook.unmount();
  expect(hook.result.current[1](4)).toBe(false);
  expect(location.search).toBe("");
});

function router(page: number) {
  let url = new URL("https://example.invalid/?page=" + page);
  const stop = vi.fn();
  const adapter = {
    read: vi.fn(() => url),
    write: vi.fn((next: URL, _mode: "push" | "replace") => { url = next; }),
    subscribe: vi.fn((_notify: () => void) => stop),
  };
  return { adapter, stop, notify: () => adapter.subscribe.mock.lastCall![0]() };
}

it("disconnects swapped adapters, ignores queued notifications and keeps borrowed URLs intact", async () => {
  const user = userEvent.setup();
  const a = router(4);
  const b = router(8);
  const tree = (adapter: UrlStateAdapter) =>
    <UrlStateProvider adapter={adapter}><Count /><Count /></UrlStateProvider>;
  const view = render(tree(a.adapter));
  const original = a.adapter.read();
  expect(a.adapter.subscribe).toHaveBeenCalledTimes(1);
  await user.click(screen.getAllByRole("button")[0]);
  expect(original.search).toBe("?page=4");
  expect(screen.getAllByText("5")).toHaveLength(2);
  expect(a.adapter.write).toHaveBeenCalledTimes(1);
  expect(a.adapter.write.mock.lastCall![1]).toBe("push");
  view.rerender(tree(b.adapter));
  expect(a.stop).toHaveBeenCalledTimes(1);
  expect(screen.getAllByText("8")).toHaveLength(2);
  b.adapter.read().search = "?page=9";
  act(a.notify);
  expect(screen.getAllByText("8")).toHaveLength(2);
  act(b.notify);
  expect(screen.getAllByText("9")).toHaveLength(2);
  expect(b.adapter.write).not.toHaveBeenCalled();
  view.unmount();
  expect(b.stop).toHaveBeenCalledTimes(1);
  b.adapter.read.mockClear();
  act(b.notify);
  expect(b.adapter.read).not.toHaveBeenCalled();
});

it("handles a failed read and rejects a broken adapter before use", () => {
  const { adapter } = router(2);
  adapter.read.mockImplementation(() => { throw Error("unavailable"); });
  const view = render(<UrlStateProvider adapter={adapter}><Count /></UrlStateProvider>);
  expect(screen.getByText("1")).toBeTruthy();
  screen.getByRole("button").click();
  expect(adapter.write).not.toHaveBeenCalled();
  view.unmount();
  expect(() => render(<UrlStateProvider adapter={{} as never}><Count /></UrlStateProvider>))
    .toThrow(TypeError);
  adapter.subscribe.mockImplementation(() => { throw Error("unavailable"); });
  expect(() => render(<UrlStateProvider adapter={adapter}><Count /></UrlStateProvider>))
    .toThrow("URL subscription failed");
});

it("keeps equivalent numeric spellings without a push and removes explicit defaults", () => {
  history.replaceState(null, "", "?page=2.0&size=10");
  const page = renderHook(() => useUrlState("page", numberCodec, 1));
  const size = renderHook(() => useUrlState("size", numberCodec, 10));
  const push = vi.spyOn(history, "pushState");
  act(() => { expect(page.result.current[1](2, "push")).toBe(true); });
  expect(push).not.toHaveBeenCalled();
  expect(location.search).toBe("?page=2.0&size=10");
  act(() => { expect(size.result.current[1](10)).toBe(true); });
  expect(location.search).toBe("?page=2.0");
});

it("ignores delayed callbacks from a previous subscription on the same store", () => {
  const { adapter } = router(3);
  const tree = (visible: boolean) =>
    <UrlStateProvider adapter={adapter}>{visible && <Count />}</UrlStateProvider>;
  const view = render(tree(true));
  const expired = adapter.subscribe.mock.lastCall![0];
  view.rerender(tree(false));
  view.rerender(tree(true));
  adapter.read().search = "?page=7";
  act(expired);
  expect(screen.getByText("3")).toBeTruthy();
  act(adapter.subscribe.mock.lastCall![0]);
  expect(screen.getByText("7")).toBeTruthy();
});

it("applies the committed inline codec and fallback to delayed writes on the same key", () => {
  const hook = renderHook(({ max, fallback }) => useUrlState("page", {
    ...numberCodec, validate: n => n >= 1 && n <= max,
  }, fallback), { initialProps: { max: 5, fallback: 1 } });
  const set = hook.result.current[1];
  const push = vi.spyOn(history, "pushState");
  hook.rerender({ max: 2, fallback: 1 });
  expect(set(5, "push")).toBe(false);
  expect(push).not.toHaveBeenCalled();
  expect(location.search).toBe("");
  hook.rerender({ max: 2, fallback: 2 });
  act(() => { expect(set(1)).toBe(true); });
  expect(location.search).toBe("?page=1");
  hook.rerender({ max: 2, fallback: 2 });
  act(() => { expect(set(2)).toBe(true); });
  expect(location.search).toBe("");
  expect(hook.result.current[0]).toBe(2);
});

it("uses the latest fallback even when the codec object has not changed", () => {
  const hook = renderHook((fallback: number) => useUrlState("n", numberCodec, fallback),
    { initialProps: 1 });
  const set = hook.result.current[1];
  hook.rerender(2);
  act(() => { expect(set(1)).toBe(true); });
  expect(location.search).toBe("?n=1");
});

it("isolates unsubscribe exceptions during both replacement and final teardown", async () => {
  const log = vi.spyOn(console, "error");
  const user = userEvent.setup();
  const a = router(2);
  const b = router(3);
  for (const { stop } of [a, b]) {
    stop.mockImplementation(() => { throw Error("https://example.invalid/private"); });
  }
  const tree = (adapter: UrlStateAdapter) =>
    <UrlStateProvider adapter={adapter}><Count /><Count /></UrlStateProvider>;
  const view = render(tree(a.adapter));
  view.rerender(tree(b.adapter));
  expect(a.stop).toHaveBeenCalledTimes(1);
  expect(screen.getAllByText("3")).toHaveLength(2);
  act(a.notify);
  await user.click(screen.getAllByRole("button")[0]);
  expect(screen.getAllByText("4")).toHaveLength(2);
  expect(b.adapter.write).toHaveBeenCalledTimes(1);
  view.unmount();
  expect(b.stop).toHaveBeenCalledTimes(1);
  b.adapter.read.mockClear();
  act(b.notify);
  expect(b.adapter.read).not.toHaveBeenCalled();
  expect(log).not.toHaveBeenCalled();
});
