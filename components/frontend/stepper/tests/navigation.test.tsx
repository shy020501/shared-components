import { useLayoutEffect } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { act, cleanup, render, renderHook } from "@testing-library/react";
import { useStepper, type StepperOptions, type StepperState, type StepperStep } from "@shared-components/stepper";

afterEach(cleanup);

function deferred() {
  let resolve!: (value: boolean) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<boolean>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

const step = (id: string, validate?: StepperStep["validate"]): StepperStep => ({
  id, label: "같은 문구", validate,
});
const a = step("a");
const b = step("b");
const c = step("c");
function setup(steps: readonly StepperStep[], onComplete = vi.fn<() => void>()) {
  const hook = renderHook((props: StepperOptions) => useStepper(props), {
    initialProps: { steps, onComplete } as StepperOptions, reactStrictMode: true,
  });
  return { ...hook, onComplete };
}

async function run(action: () => Promise<boolean>, expected = true) {
  await act(async () => { expect(await action()).toBe(expected); });
}

test("empty, first, unknown and current destinations have no side effects", async () => {
  const { result, rerender, onComplete } = setup([]);
  expect(result.current).toMatchObject({ currentId: null, progress: 0, completedIds: [], error: null });
  await run(result.current.next, false);
  await run(result.current.back, false);
  await run(() => result.current.goTo("a"), false);
  const validate = vi.fn(() => true);
  rerender({ steps: [step("a", validate)], onComplete });
  await run(result.current.back, false);
  await run(() => result.current.goTo("a"), false);
  await run(() => result.current.goTo("missing"), false);
  expect(validate).not.toHaveBeenCalled();
  expect(onComplete).not.toHaveBeenCalled();
});

test("direct navigation validates in sequence, stops on failure and invalidates on back", async () => {
  const calls: string[] = [];
  const first = step("a", () => { calls.push("a"); return true; });
  let valid = false;
  const second = step("b", async () => { calls.push("b"); return valid; });
  const last = step("c", () => { calls.push("c"); return true; });
  const { result, onComplete } = setup([first, second, last, step("d")]);
  const go = result.current.goTo;
  await run(() => go("d"), false);
  expect(calls).toEqual(["a", "b"]);
  expect(result.current).toMatchObject({ currentId: "b", progress: 25, completedIds: ["a"] });
  expect(result.current.error).toBeTruthy();
  valid = true;
  await run(() => go("d"));
  expect(calls).toEqual(["a", "b", "b", "c"]);
  expect(result.current).toMatchObject({ currentId: "d", progress: 75, error: null });
  await run(result.current.back);
  expect(result.current.completedIds).toEqual(["a", "b"]);
  await run(() => go("a"));
  expect(result.current.completedIds).toEqual([]);
  await run(result.current.next);
  expect(calls).toEqual(["a", "b", "b", "c", "a"]);
  expect(onComplete).not.toHaveBeenCalled();
});

test.each(["throw", "reject", "nonboolean"])("safe failure and retry after %s", async mode => {
  const validate = vi.fn(() => true).mockImplementationOnce(() => {
    if (mode === "throw") throw Error("private");
    if (mode === "reject") return Promise.reject(Error("private")) as never;
    return "yes" as never;
  });
  const { result, onComplete } = setup([step("a", validate)]);
  await run(result.current.next, false);
  expect(result.current.error).toBeTruthy();
  expect(result.current.error).not.toContain("private");
  expect(result.current.pending).toBe(false);
  expect(onComplete).not.toHaveBeenCalled();
  await run(result.current.next);
  expect(result.current.error).toBeNull();
  expect(onComplete).toHaveBeenCalledTimes(1);
});

test("same-turn re-entry, pending back and skip, label and function churn, latest completion", async () => {
  const wait = deferred();
  const validate = vi.fn((_signal: AbortSignal) => wait.promise);
  const { result, onComplete, rerender } = setup([a, step("b", validate)]);
  await run(result.current.next);
  let moving!: Promise<boolean>;
  await act(async () => {
    moving = result.current.next();
    expect(await result.current.next()).toBe(false);
    expect(await result.current.back()).toBe(false);
    expect(await result.current.goTo("a")).toBe(false);
  });
  expect(result.current.pending).toBe(true);
  const latest = vi.fn();
  const replacement = vi.fn(() => true);
  for (let i = 0; i < 5; i++) {
    rerender({ steps: [{ ...a }, { ...step("b", replacement), revision: 0, label: String(i) }], onComplete: latest });
  }
  expect(validate.mock.calls[0][0].aborted).toBe(false);
  await run(() => { wait.resolve(true); return moving; });
  expect(result.current).toMatchObject({ pending: false, progress: 100, finished: true });
  expect(validate).toHaveBeenCalledTimes(1);
  expect(replacement).not.toHaveBeenCalled();
  expect(onComplete).not.toHaveBeenCalled();
  await run(result.current.next, false);
  await run(result.current.back, false);
  await run(() => result.current.goTo("a"), false);
  rerender({ steps: [c], onComplete: latest });
  expect(result.current).toMatchObject({ progress: 0, finished: true });
  await run(result.current.next, false);
  expect(latest).toHaveBeenCalledTimes(1);
  act(result.current.reset);
  expect(result.current.finished).toBe(false);
  await run(result.current.next);
  expect(latest).toHaveBeenCalledTimes(2);
});

test.each(["revision", "remove", "reset", "unmount"])("invalidates pending work on %s", async mode => {
  const old = deferred();
  const fresh = deferred();
  const validate = vi.fn((_signal: AbortSignal) => fresh.promise).mockReturnValueOnce(old.promise);
  const current = step("c", validate);
  const { result, rerender, unmount, onComplete } = setup([a, b, current]);
  await run(() => result.current.goTo("c"));
  const retained = result.current.next;
  let moving!: Promise<boolean>;
  act(() => { moving = retained(); });
  if (mode === "reset") act(result.current.reset);
  if (mode === "unmount") unmount();
  if (mode === "revision") rerender({ steps: [a, b, { ...current, revision: "0" }], onComplete });
  if (mode === "remove") rerender({ steps: [a, b], onComplete });
  expect(validate.mock.calls[0][0].aborted).toBe(true);
  expect(await moving).toBe(false);
  if (mode === "revision") {
    expect(result.current.completedIds).toEqual(["a", "b"]);
    act(() => { moving = retained(); });
    expect(validate.mock.calls[1][0].aborted).toBe(false);
  }
  await act(async () => {
    if (mode === "reset") old.reject(Error("late"));
    else old.resolve(true);
  });
  expect(onComplete).not.toHaveBeenCalled();
  expect(result.current.error).toBeNull();
  if (mode === "reset") expect(result.current).toMatchObject({ currentId: "a", progress: 0, pending: false });
  if (mode === "unmount") await run(retained, false);
  if (mode === "remove") {
    expect(result.current).toMatchObject({ currentId: "b", progress: 100, finished: false });
    await run(retained);
    expect(onComplete).toHaveBeenCalledTimes(1);
  }
  if (mode === "revision") {
    expect(result.current.pending).toBe(true);
    await run(() => { fresh.resolve(true); return moving; });
    expect(validate).toHaveBeenCalledTimes(2);
    expect(onComplete).toHaveBeenCalledTimes(1);
  }
});

test("insertion, reorder, revision and deleting current retain only identical passed prefix", async () => {
  const { result, rerender, onComplete } = setup([a, b, c]);
  const change = (...steps: StepperStep[]) => rerender({ steps, onComplete });
  await run(() => result.current.goTo("c"));
  change(a, step("new"), b, c);
  expect(result.current).toMatchObject({ currentId: "new", completedIds: ["a"], progress: 25 });
  change(a, b, c);
  expect(result.current.currentId).toBe("b");
  await run(result.current.next);
  change(a, { ...b, revision: 1 }, c);
  expect(result.current.completedIds).toEqual(["a"]);
  change(b, a, c);
  expect(result.current).toMatchObject({ currentId: "b", completedIds: [] });
  change();
  expect(result.current).toMatchObject({ currentId: null, progress: 0 });
});

test("shortened list requires explicit completion without validating twice", async () => {
  const validate = vi.fn(() => true);
  const only = step("only", validate);
  const { result, rerender, onComplete } = setup([only, b]);
  await run(result.current.next);
  rerender({ steps: [only], onComplete });
  expect(result.current).toMatchObject({ finished: false, progress: 100, currentId: "only" });
  expect(onComplete).not.toHaveBeenCalled();
  await run(result.current.next);
  expect(validate).toHaveBeenCalledTimes(1);
  expect(onComplete).toHaveBeenCalledTimes(1);
});

test("completion is locked even within a throwing callback", async () => {
  let again!: Promise<boolean>;
  const onComplete = vi.fn(() => { again = result.current.next(); throw Error("secret"); });
  const { result } = setup([a], onComplete);
  await run(result.current.next);
  expect(await again).toBe(false);
  expect(result.current.error).toBeTruthy();
  expect(result.current.error).not.toContain("secret");
  expect(onComplete).toHaveBeenCalledTimes(1);
});

test.each([undefined, [a, a], [step(" ")], [step(1 as never)], [{ ...a, label: "" }],
  [{ ...a, revision: Infinity }], [{ ...a, revision: NaN }], [{ ...a, revision: null }],
  [{ ...a, validate: false }], Array(1)].map(value => ({ value })))("rejects invalid steps before effects %#", ({ value: bad }) => {
  const callback = vi.fn();
  expect(() => setup(bad as unknown as StepperStep[], callback)).toThrow(TypeError);
  expect(callback).not.toHaveBeenCalled();
});

test("an earlier change cancels an intermediate step during a jump", async () => {
  const waiting = deferred();
  const middle = vi.fn((_signal: AbortSignal) => waiting.promise);
  const later = vi.fn(() => true);
  const steps = [a, step("b", middle), step("c", later), step("d")];
  const { result, rerender, onComplete } = setup(steps);
  let moving!: Promise<boolean>;
  await act(async () => { moving = result.current.goTo("d"); });
  expect(result.current).toMatchObject({ pending: true, currentId: "b", completedIds: ["a"] });
  rerender({ steps: [{ ...a, revision: 1 }, ...steps.slice(1)], onComplete });
  expect(await moving).toBe(false);
  expect(middle.mock.calls[0][0].aborted).toBe(true);
  await act(async () => waiting.resolve(true));
  expect(later).not.toHaveBeenCalled();
  expect(result.current).toMatchObject({ currentId: "a", pending: false, progress: 0 });
});

test("repeated resets and unmount release each active validator", async () => {
  const signals: AbortSignal[] = [];
  const validate = (signal: AbortSignal) => {
    signals.push(signal);
    return new Promise<boolean>(() => {});
  };
  const { result, unmount, onComplete } = setup([step("a", validate)]);
  for (let i = 0; i < 20; i++) {
    let moving!: Promise<boolean>;
    act(() => { moving = result.current.next(); });
    if (i === 19) unmount();
    else act(result.current.reset);
    expect(await moving).toBe(false);
  }
  expect(new Set(signals).size).toBe(20);
  expect(signals.every(signal => signal.aborted)).toBe(true);
  expect(onComplete).not.toHaveBeenCalled();
});

test.each(["current", "retained", "reset", "insert"])("child layout uses the newly committed revision with %s methods", async mode => {
  const old = vi.fn(() => true);
  const validate = vi.fn(() => false);
  const onComplete = vi.fn();
  let state!: StepperState;
  let retained!: StepperState;
  let results!: Promise<boolean[]>;
  function Child({ ready, wizard }: { ready: boolean; wizard: StepperState }) {
    useLayoutEffect(() => {
      if (!ready) return;
      const api = mode === "retained" ? retained : wizard;
      const first = api.next();
      const duplicate = wizard.next();
      if (mode === "reset") retained.reset();
      results = Promise.all([first, duplicate]);
    }, [ready]);
    return null;
  }
  function Host({ phase }: { phase: number }) {
    const first = phase === 2 ? { ...a, revision: 1, validate } : { ...a, validate: old };
    const steps = phase === 0 ? [first, b] : phase === 2 && mode === "insert"
      ? [step("before", validate), { ...a, validate: old }] : [first];
    state = useStepper({ steps, onComplete });
    return <Child ready={phase === 2} wizard={state} />;
  }
  const { rerender } = render(<Host phase={0} />);
  retained = state;
  await run(state.next);
  rerender(<Host phase={1} />);
  expect(state).toMatchObject({ progress: 100, finished: false });
  await act(async () => { rerender(<Host phase={2} />); });
  expect(old).toHaveBeenCalledTimes(1);
  expect(onComplete).not.toHaveBeenCalled();
  expect(validate).toHaveBeenCalledTimes(1);
  expect(await results).toEqual([false, false]);
  expect(state).toMatchObject({ progress: 0, finished: false, pending: false });
  expect(!!state.error).toBe(mode !== "reset");
});

test("the old signal alone is aborted when child layout starts a replacement", async () => {
  const old = deferred();
  const fresh = deferred();
  const validate = vi.fn((_signal: AbortSignal) => fresh.promise).mockReturnValueOnce(old.promise);
  const onComplete = vi.fn();
  let beforeOwner!: Promise<boolean>;
  let first!: Promise<boolean>;
  let second!: Promise<boolean>;
  function Child({ revision, wizard }: { revision: number; wizard: StepperState }) {
    useLayoutEffect(() => {
      if (revision === 0) beforeOwner = wizard.next();
      else second = wizard.next();
    }, [revision]);
    return null;
  }
  function Host({ revision }: { revision: number }) {
    const wizard = useStepper({ steps: [{ ...a, revision, validate }], onComplete });
    useLayoutEffect(() => {
      expect(validate).not.toHaveBeenCalled();
      first = wizard.next();
    }, []);
    return <Child wizard={wizard} revision={revision} />;
  }
  const { rerender } = render(<Host revision={0} />);
  rerender(<Host revision={1} />);
  expect(validate).toHaveBeenCalledTimes(2);
  expect(validate.mock.calls[0][0].aborted).toBe(true);
  expect(validate.mock.calls[1][0].aborted).toBe(false);
  expect(await beforeOwner).toBe(false);
  expect(await first).toBe(false);
  old.resolve(true);
  expect(onComplete).not.toHaveBeenCalled();
  await run(() => { fresh.resolve(true); return second; });
  expect(onComplete).toHaveBeenCalledTimes(1);
});

test("partial messages translate a pending and existing error without reset", async () => {
  const wait = deferred();
  const validate = vi.fn((_signal: AbortSignal) => wait.promise);
  const steps = [a, step("b", validate)];
  const { result, rerender, onComplete } = setup(steps);
  await run(result.current.next);
  let moving!: Promise<boolean>;
  act(() => { moving = result.current.next(); });
  rerender({ steps, onComplete, messages: { validationError: "Please check." } });
  expect(result.current.pending).toBe(true);
  expect(validate.mock.calls[0][0].aborted).toBe(false);
  await run(() => { wait.resolve(false); return moving; }, false);
  expect(result.current.error).toBe("Please check.");
  rerender({ steps, onComplete, messages: { back: "Back" } });
  expect(result.current.error).toBe("입력 내용을 확인한 뒤 다시 시도하세요.");
  expect(result.current.completedIds).toEqual(["a"]);
  expect(validate).toHaveBeenCalledTimes(1);
});
