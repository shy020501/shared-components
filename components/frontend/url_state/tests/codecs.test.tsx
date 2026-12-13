import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
  type Codec, booleanCodec, numberCodec, stringArrayCodec, stringCodec, useUrlState,
} from "@shared-components/url-state";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  history.replaceState(null, "", "/");
});

it.each(["", " ", " 1", "2 ", "3\n", "0xA", "1_0", "1,2", "1e", ".", "-", "Infinity",
  "-Infinity", "NaN", "2e309"])("rejects invalid decimal %j", raw => {
  const url = "?n=" + encodeURIComponent(raw);
  history.replaceState(null, "", url);
  expect(renderHook(() => useUrlState("n", numberCodec, 7)).result.current[0]).toBe(7);
  expect(location.search).toBe(url);
});

it.each(["0", "-12", "+3.5", ".5", "2.", "1e-7", "1.5E+3", "5e-324"])(
  "reads finite decimal %s", raw => {
    expect(numberCodec.parse([raw])).toBe(Number(raw));
  },
);

it("rejects repeated and missing scalar values without modifying the URL", () => {
  for (const query of ["?k=a&k=b", "?k=1&k=2", "?k=true&k=true", "?foreign=1"]) {
    history.replaceState(null, "", query);
    const hook = renderHook(() => [
      useUrlState("k", stringCodec, "missing")[0],
      useUrlState("k", numberCodec, 0)[0],
      useUrlState("k", booleanCodec, false)[0],
    ]);
    expect(hook.result.current).toEqual(["missing", 0, false]);
    expect(location.search).toBe(query);
    hook.unmount();
  }
});

it("distinguishes empty from missing and round trips Unicode, separators and arbitrary keys", () => {
  const key = "a#?&+ 한글";
  const { result } = renderHook(() => useUrlState(key, stringCodec, "missing"));
  for (const next of ["", "🌱 +%&=#", "missing"]) {
    act(() => { expect(result.current[1](next)).toBe(true); });
    expect(result.current[0]).toBe(next);
    expect(new URL(location.href).searchParams.get(key)).toBe(next === "missing" ? null : next);
  }
});

it("preserves order, duplicates and empty array elements and deletes on reset", () => {
  history.replaceState(null, "", "?k=a&k&k=a");
  const { result } = renderHook(() => useUrlState("k", stringArrayCodec, []));
  expect(result.current[0]).toEqual(["a", "", "a"]);
  act(() => { expect(result.current[1](["", "+", "+"])).toBe(true); });
  expect(result.current[0]).toEqual(["", "+", "+"]);
  expect(location.search).toBe("?k=&k=%2B&k=%2B");
  act(() => { expect(result.current[1]([])).toBe(true); });
  expect(location.search).toBe("");
  expect(result.current[0]).toEqual([]);
});

it("only interprets lower-case boolean literals", () => {
  for (const raw of ["True", "FALSE", "1", "0", " true", ""]) {
    expect(() => booleanCodec.parse([raw])).toThrow(TypeError);
  }
  const { result } = renderHook(() => useUrlState("k", booleanCodec, true));
  act(() => { expect(result.current[1](false)).toBe(true); });
  expect(location.search).toBe("?k=false");
  expect(result.current[0]).toBe(false);
  act(() => { expect(result.current[1](true)).toBe(true); });
  expect(location.search).toBe("");
});

it("blocks invalid runtime writes before history, including wrong types and malformed text", () => {
  const { result } = renderHook(() => [
    useUrlState("n", numberCodec, 1)[1],
    useUrlState("s", stringCodec, "")[1],
    useUrlState("a", stringArrayCodec, [])[1],
    useUrlState("b", booleanCodec, false)[1],
  ] as const);
  const [n, s, a, b] = result.current;
  for (const value of [NaN, Infinity, -Infinity, "1" as never]) expect(n(value)).toBe(false);
  expect(n(2, "append" as never)).toBe(false);
  expect(s(3 as never)).toBe(false);
  expect(s("\ud800")).toBe(false);
  expect(a([null as never])).toBe(false);
  expect(a(new Array(1))).toBe(false);
  expect(b("true" as never)).toBe(false);
  expect(location.search).toBe("");
});

const range: Codec<{ page: number }> = {
  parse: values => ({ page: numberCodec.parse(values) }),
  serialize: value => [String(value.page)],
  validate: value => Number.isInteger(value.page) && value.page >= 1 && value.page <= 3,
};

it("uses custom object parsing, inclusive limits and serialized equality for reset", () => {
  history.replaceState(null, "", "?page=4");
  const { result } = renderHook(() => useUrlState("page", range, { page: 1 }));
  expect(result.current[0]).toEqual({ page: 1 });
  expect(result.current[1]({ page: 0 })).toBe(false);
  expect(location.search).toBe("?page=4");
  act(() => { expect(result.current[1]({ page: 3 })).toBe(true); });
  expect(result.current[0]).toEqual({ page: 3 });
  act(() => { expect(result.current[1]({ page: 1 })).toBe(true); });
  expect(location.search).toBe("");
});

it("contains parser and validator errors and refuses lossy or malformed serialization", () => {
  history.replaceState(null, "", "?k=2");
  function fail(): never { throw Error("private diagnostic"); }
  const log = vi.spyOn(console, "error");
  for (const change of [
    { parse: fail },
    { validate: (n: number) => n === 1 || fail() },
    { validate: (n: number) => n === 1 },
  ]) {
    const { result } = renderHook(() => useUrlState("k", { ...numberCodec, ...change }, 1));
    expect(result.current[0]).toBe(1);
    expect(result.current[1](3)).toBe(false);
  }
  for (const serialize of [fail, () => [] as string[], () => "bad" as never, () => [23 as never],
    (n: number) => n === 1 ? ["1"] : [], (n: number) => [String(n + 1)]]) {
    const { result } = renderHook(() => useUrlState("k", { ...numberCodec, serialize }, 1));
    expect(result.current[1](3)).toBe(false);
  }
  expect(location.search).toBe("?k=2");
  expect(log).not.toHaveBeenCalled();
});

it("refuses invalid static configuration before subscribing", () => {
  const listen = vi.spyOn(window, "addEventListener");
  for (const key of ["", " ", "\ud800", 1 as never]) {
    expect(() => renderHook(() => useUrlState(key, numberCodec, 1))).toThrow(TypeError);
  }
  expect(() => renderHook(() => useUrlState("a", stringArrayCodec, ["x"]))).toThrow(TypeError);
  expect(() => renderHook(() => useUrlState("n", numberCodec, NaN))).toThrow(TypeError);
  expect(() => renderHook(() => useUrlState("k", {} as never, 0))).toThrow(TypeError);
  expect(listen.mock.calls.filter(([key]) => key === "popstate")).toHaveLength(0);
});

it("rejects custom fallback validation failures before external effects", () => {
  const listen = vi.spyOn(window, "addEventListener");
  const write = vi.spyOn(history, "replaceState");
  const serialize = vi.fn(numberCodec.serialize);
  for (const validate of [
    (n: number) => n > 0,
    () => { throw Error("private diagnostic"); },
    () => "yes" as never,
  ]) {
    expect(() => renderHook(() => useUrlState("k", { ...numberCodec, validate, serialize }, 0)))
      .toThrow(new TypeError("Invalid query fallback"));
  }
  expect(serialize).not.toHaveBeenCalled();
  expect(write).not.toHaveBeenCalled();
  expect(listen.mock.calls.filter(([name]) => name === "popstate")).toHaveLength(0);
});

it("defers serialization to writes when a custom codec has no validator", () => {
  const serialize = vi.fn(() => { throw Error("private diagnostic"); });
  const { result } = renderHook(() => useUrlState("k", { parse: numberCodec.parse, serialize }, 4));
  expect(result.current[0]).toBe(4);
  expect(serialize).not.toHaveBeenCalled();
  expect(result.current[1](3, "push")).toBe(false);
  expect(location.search).toBe("");
});
