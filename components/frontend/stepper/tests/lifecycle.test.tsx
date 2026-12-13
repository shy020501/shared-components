import { Activity, memo, useLayoutEffect } from "react";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { useStepper, type StepperState } from "@shared-components/stepper";

afterEach(cleanup);

const first = { id: "a", label: "A" };
const last = { id: "b", label: "B" };

test.each(["revision", "insert", "remove"])("child cleanup cannot complete the old fully validated list on %s", async mode => {
  const old = vi.fn();
  const latest = vi.fn();
  const validate = vi.fn(() => false);
  let wizard!: StepperState;
  let moving!: Promise<boolean>;
  function Child({ next }: Pick<StepperState, "next">) {
    useLayoutEffect(() => () => { moving = next(); }, []);
    return null;
  }
  function Host({ phase }: { phase: number }) {
    const changed = { ...first, revision: 1, validate };
    const updated = mode === "revision" ? [changed] : mode === "insert"
      ? [{ ...last, validate }, first] : [];
    wizard = useStepper({
      steps: phase === 0 ? [first, last] : phase === 1 ? [first] : updated,
      onComplete: phase < 2 ? old : latest,
    });
    return phase === 2 ? null : <Child next={wizard.next} />;
  }
  const { rerender } = render(<Host phase={0} />);
  await act(async () => { expect(await wizard.next()).toBe(true); });
  rerender(<Host phase={1} />);
  expect(wizard).toMatchObject({ progress: 100, finished: false });
  rerender(<Host phase={2} />);
  expect(await moving).toBe(false);
  expect(old).not.toHaveBeenCalled();
  expect(latest).not.toHaveBeenCalled();
  expect(wizard).toMatchObject({ progress: 0, pending: false, finished: false });
  expect(validate).not.toHaveBeenCalled();
  if (mode !== "remove") {
    await act(async () => { expect(await wizard.next()).toBe(false); });
    expect(validate).toHaveBeenCalledTimes(1);
    expect(wizard.error).toBeTruthy();
    expect(latest).not.toHaveBeenCalled();
  }
});

test("100% completion locks immediately, then reset or unmount cancels before notification", async () => {
  const onComplete = vi.fn();
  let wizard!: StepperState;
  function Host({ short }: { short: boolean }) {
    wizard = useStepper({ steps: short ? [first] : [first, last], onComplete });
    return null;
  }
  for (const reset of [true, false]) {
    const view = render(<Host short={false} />);
    await act(async () => { await wizard.next(); });
    view.rerender(<Host short />);
    expect(wizard.progress).toBe(100);
    let results!: Promise<boolean[]>;
    act(() => {
      results = Promise.all([wizard.next(), wizard.next()]);
      if (reset) wizard.reset();
      else view.unmount();
    });
    expect(await results).toEqual([false, false]);
    if (reset) expect(wizard.progress).toBe(0);
    expect(onComplete).not.toHaveBeenCalled();
    view.unmount();
  }
});

test.each(["initial", "retained", "pending"])("Activity blocks hidden work and restores a fresh request: %s", async mode => {
  const onComplete = vi.fn();
  const validate = vi.fn((_signal: AbortSignal): boolean | Promise<boolean> => true);
  if (mode === "pending") validate.mockImplementationOnce(() => new Promise<boolean>(() => {}));
  let wizard!: StepperState;
  function Host({ revision }: { revision: number }) {
    wizard = useStepper({ steps: [{ ...first, revision, validate }], onComplete });
    return null;
  }
  const view = (visible: boolean, revision: number) => (
    <Activity mode={visible ? "visible" : "hidden"}><Host revision={revision} /></Activity>
  );
  const { rerender } = render(view(mode !== "initial", 0));
  const saved = wizard.next;
  let pending!: Promise<boolean>;
  if (mode === "pending") act(() => { pending = saved(); });
  rerender(view(false, 1));
  if (mode === "pending") {
    expect(validate.mock.calls[0][0].aborted).toBe(true);
    expect(await pending).toBe(false);
    validate.mockClear();
  }
  for (const revision of [2, 3, 4]) {
    await act(async () => { expect(await saved()).toBe(false); });
    rerender(view(false, revision));
  }
  expect(validate).not.toHaveBeenCalled();
  expect(onComplete).not.toHaveBeenCalled();
  const stillHidden = saved();
  rerender(view(true, 5));
  expect(await stillHidden).toBe(false);
  expect(wizard).toMatchObject({ pending: false, progress: 0, finished: false });
  await act(async () => { expect(await saved()).toBe(true); });
  expect(validate).toHaveBeenCalledTimes(1);
  expect(onComplete).toHaveBeenCalledTimes(1);
});

test("only the connected owner starts work on first display and reveal", async () => {
  const validate = vi.fn((_signal: AbortSignal) => new Promise<boolean>(() => {}));
  const onComplete = vi.fn();
  const moves: Promise<boolean>[] = [];
  const early: Promise<boolean>[] = [];
  function Child({ next }: Pick<StepperState, "next">) {
    useLayoutEffect(() => { early.push(next(), next()); }, []);
    return null;
  }
  function Host() {
    const wizard = useStepper({ steps: [{ ...first, validate }], onComplete });
    useLayoutEffect(() => {
      expect(validate).toHaveBeenCalledTimes(moves.length / 2);
      moves.push(wizard.next(), wizard.next());
    }, []);
    return <Child next={wizard.next} />;
  }
  const view = (visible: boolean) => <Activity mode={visible ? "visible" : "hidden"}><Host /></Activity>;
  const { rerender, unmount } = render(view(true));
  expect(validate).toHaveBeenCalledTimes(1);
  rerender(view(false));
  expect(validate.mock.calls[0][0].aborted).toBe(true);
  rerender(view(true));
  expect(validate).toHaveBeenCalledTimes(2);
  expect(validate.mock.calls[1][0].aborted).toBe(false);
  unmount();
  expect(validate.mock.calls[1][0].aborted).toBe(true);
  expect(await Promise.all(early)).toEqual([false, false, false, false]);
  expect(await Promise.all(moves)).toEqual([false, false, false, false]);
  expect(onComplete).not.toHaveBeenCalled();
});

test.each([0, 1])("immediate memo reveal does not replay hidden calls at revision %i", async revision => {
  const validate = vi.fn(() => true);
  const onComplete = vi.fn();
  let wizard!: StepperState;
  let connected = false;
  let fromOwner!: Promise<boolean>;
  let beforeOwner!: Promise<boolean>;
  function Child() {
    useLayoutEffect(() => {
      if (connected) beforeOwner = wizard.next();
    }, []);
    return null;
  }
  const Host = memo(function Host({ version }: { version: number }) {
    wizard = useStepper({ steps: [{ ...first, validate, revision: version }], onComplete });
    useLayoutEffect(() => {
      if (connected) {
        expect(validate).not.toHaveBeenCalled();
        fromOwner = wizard.next();
      }
      connected = true;
    }, []);
    return <Child />;
  });
  const view = (visible: boolean, version: number) => (
    <Activity mode={visible ? "visible" : "hidden"}><Host version={version} /></Activity>
  );
  const { rerender } = render(view(true, 0));
  rerender(view(false, revision));
  const hidden = wizard.next();
  rerender(view(true, revision));
  await act(async () => {
    expect(await hidden).toBe(false);
    expect(await beforeOwner).toBe(false);
    expect(await fromOwner).toBe(true);
  });
  expect(validate).toHaveBeenCalledTimes(1);
  expect(onComplete).toHaveBeenCalledTimes(1);
});

test("hidden back, goTo and reset leave a completed prefix intact", async () => {
  const onComplete = vi.fn();
  let wizard!: StepperState;
  function Host() {
    wizard = useStepper({ steps: [first, last], onComplete });
    return null;
  }
  const view = (visible: boolean) => <Activity mode={visible ? "visible" : "hidden"}><Host /></Activity>;
  const { rerender } = render(view(true));
  await act(async () => { expect(await wizard.next()).toBe(true); });
  const saved = wizard;
  rerender(view(false));
  expect(await saved.back()).toBe(false);
  expect(await saved.goTo("a")).toBe(false);
  saved.reset();
  rerender(view(true));
  expect(wizard).toMatchObject({ currentId: "b", progress: 50, completedIds: ["a"] });
  expect(onComplete).not.toHaveBeenCalled();
});
