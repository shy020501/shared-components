import { StrictMode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ResizablePanel, type ResizablePanelProps, type Sizes } from "@shared-components/resizable-panel";

const left = { id: "a", label: "목록", content: "목록 내용", collapsible: true };
const right = { id: "b", label: "본문", content: "본문 내용" };
const pair = [left, right];
const folded = { a: 0, b: 100 };

beforeEach(() => {
  // jsdom has no layout. Real measurements and observer callbacks run in Chrome.
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    disconnect() {}
  });
  vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(400);
  vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(400);
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(400);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(400);
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    return new DOMRect(100, 100, this.getAttribute("role") === "separator" ? 24 : 400, 400);
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const invalid: Partial<ResizablePanelProps>[] = [
  { panels: [] }, { panels: [left] }, { panels: [left, left] },
  { panels: [{ ...left, id: "  " }, right] },
  { panels: [left, { ...right, label: "" }] },
  { panels: [left, { ...right, min: -1 }] },
  { panels: [{ ...left, max: Infinity }, right] },
  { panels: [{ ...left, max: 101 }, right] },
  { panels: [{ ...left, min: 31, max: 30 }, right] },
  { panels: [{ ...left, min: 60 }, { ...right, min: 41 }] },
  { panels: [{ ...left, max: 49 }, { ...right, max: 50 }] },
  { sizes: { a: 30, b: 69 } }, { initialSizes: { a: 100 } },
  { sizes: { a: 20, c: 80 } }, { sizes: { a: 100, b: 0, extra: 0 } },
  { sizes: { a: NaN, b: 100 } }, { sizes: { a: -1, b: 101 } },
  { panels: [{ ...left, min: 10 }, right], sizes: { a: 5, b: 95 } },
  { panels: [left, { ...right, min: 10 }], sizes: { a: 100, b: 0 } },
  { panels: [{ ...left, max: 20 }, right], initialSizes: { a: 21, b: 79 } },
  { sizes: null }, { initialSizes: { a: "30", b: 70 } },
  { orientation: "side" }, { className: false }, { renderHandle: 5 },
  { onSizesChange: false }, { panels: [{ ...left, collapsible: 1 }, right] },
  { panels: [left, { id: "b", label: "본문" }] },
] as Partial<ResizablePanelProps>[];

test.each(invalid)("rejects bad configuration before invoking slots %#", props => {
  const slot = vi.fn();
  const change = vi.fn();
  expect(() => render(<ResizablePanel panels={pair} renderHandle={slot}
    onSizesChange={change} {...props} />)).toThrow(/panel/i);
  expect(slot).not.toHaveBeenCalled();
  expect(change).not.toHaveBeenCalled();
});

const counted = (n: number) => Array.from({ length: n }, (_, i) => ({
  ...left, id: String(i), min: 0.75, max: 0.75,
}));

test("counts positive-minimum collapsible panes separately in each group", () => {
  const extra = Array.from({ length: 64 }, (_, i) => ({
    ...left, id: "extra" + i, min: [0, undefined, 0.25][i % 3], collapsible: i % 3 !== 2,
  }));
  const panels = [...counted(32), ...extra];
  const { container } = render(<><ResizablePanel panels={panels} /><ResizablePanel panels={panels} /></>);
  expect(container.querySelectorAll('[role="separator"]')).toHaveLength(190);
});

test.each([true, false])("rejects the 33rd counted pane before consuming the host map (replacement %s)", replace => {
  const slot = vi.fn(() => null);
  const change = vi.fn();
  const view = (n: number) => <ResizablePanel panels={[right, ...counted(n)]}
    sizes={n === 32 ? undefined : new Proxy({}, { ownKeys() { throw Error("host sizes accessed"); } })}
    renderHandle={slot} onSizesChange={change} />;
  const ui = replace ? render(view(32)) : undefined;
  slot.mockClear();
  expect(() => ui ? ui.rerender(view(33)) : render(view(33))).toThrowError(
    new RangeError("At most 32 collapsible panels with min > 0 are supported per group"));
  expect(slot).not.toHaveBeenCalled();
  expect(change).not.toHaveBeenCalled();
});

test.each([30, 45])("restores %i in place and uses equal shares after remount", async a => {
  const events: Sizes[] = [];
  const props = { panels: pair, onSizesChange: (s: Sizes) => events.push(s) };
  const initial = Object.freeze({ a, b: 100 - a });
  const user = userEvent.setup();
  const ui = render(<StrictMode><ResizablePanel {...props} initialSizes={initial} /></StrictMode>);
  const toggle = screen.getByRole("button", { name: "목록 접기" });
  await user.click(toggle);
  expect(screen.queryByText("목록 내용")!.hidden).toBe(true);
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  await user.keyboard("{Enter}");
  expect(document.activeElement).toBe(toggle);
  expect(events).toEqual([folded, initial]);
  ui.unmount();
  render(<ResizablePanel {...props} initialSizes={events[0]} />);
  await user.click(screen.getByRole("button", { name: "목록 펼치기" }));
  expect(events[2]).toEqual({ a: 50, b: 50 });
  expect(events.every(Object.isFrozen)).toBe(true);
});

test("controlled proposals wait for confirmation and never echo host changes", async () => {
  const user = userEvent.setup();
  const change = vi.fn();
  const view = (sizes: Sizes) => <ResizablePanel panels={pair} initialSizes={{ invalid: 1 }}
    sizes={sizes} onSizesChange={change} />;
  const ui = render(view({ a: 30, b: 70 }));
  const separator = screen.getByRole("separator", { name: "목록 크기" });
  separator.focus();
  await user.keyboard("{ArrowRight}");
  expect(change.mock.calls).toEqual([[{ a: 35, b: 65 }]]);
  expect(separator.getAttribute("aria-valuenow")).toBe("30");
  ui.rerender(view({ a: 45, b: 55 }));
  expect(separator.getAttribute("aria-valuenow")).toBe("45");
  await user.keyboard("{Enter}");
  expect(change).toHaveBeenLastCalledWith(folded);
  expect(separator.getAttribute("aria-valuenow")).toBe("45");
  ui.rerender(view(folded));
  ui.rerender(view({ ...folded }));
  await user.click(screen.getByRole("button"));
  expect(change.mock.calls).toEqual([[{ a: 35, b: 65 }], [folded], [{ a: 45, b: 55 }]]);
});

test("respects constraints, orientation and complete snapshots with three panes", async () => {
  const panels = [{ ...left, min: 60 }, { ...right, max: 45 }, { ...right, id: "c", max: 80 }];
  const change = vi.fn();
  const slot = vi.fn(() => <span>조절</span>);
  render(<ResizablePanel panels={panels} orientation="vertical" onSizesChange={change} renderHandle={slot} />);
  const [first, second] = screen.getAllByRole("separator");
  expect(first.getAttribute("aria-orientation")).toBe("horizontal");
  expect(second.textContent).toBe("조절");
  expect(slot).toHaveBeenCalledWith(expect.objectContaining({ beforeId: "b", afterId: "c",
    orientation: "vertical", sizes: { a: 60, b: 20, c: 20 } }));
  fireEvent.keyDown(first, { key: "ArrowDown", isComposing: true });
  expect(change).not.toHaveBeenCalled();
  const user = userEvent.setup();
  await user.click(screen.getByRole("button"));
  expect(change).toHaveBeenLastCalledWith({ a: 0, b: 45, c: 55 });
  await user.click(screen.getByRole("button"));
  expect(change).toHaveBeenLastCalledWith({ a: 60, b: 20, c: 20 });
});

test("cannot collapse beyond capacity or restore an obsolete snapshot", async () => {
  const user = userEvent.setup();
  const change = vi.fn();
  const start = { a: 30, b: 70 };
  const ui = render(<ResizablePanel panels={[left, { ...right, max: 80 }]}
    initialSizes={start} onSizesChange={change} />);
  await user.click(screen.getByRole("button"));
  expect(screen.getByRole("status").textContent).toContain("제한");
  expect(change).not.toHaveBeenCalled();
  ui.rerender(<ResizablePanel panels={pair} initialSizes={folded} onSizesChange={change} />);
  await user.click(screen.getByRole("button"));
  ui.rerender(<ResizablePanel panels={[{ ...left, min: 40 }, right]} onSizesChange={change} />);
  await user.click(screen.getByRole("button"));
  expect(screen.getByRole("status").textContent).toContain("제한");
  expect(change.mock.calls).toEqual([[folded]]);
  expect(screen.getByRole("button").getAttribute("aria-expanded")).toBe("false");
});

test("isolates host IDs from DOM and object prototypes", async () => {
  const change = vi.fn();
  const panels = [{ ...left, id: "__proto__", content: "<img src=x>" },
    { ...right, id: "constructor" }];
  render(<><ResizablePanel panels={panels} onSizesChange={change} />
    <ResizablePanel panels={panels} /></>);
  const ids = screen.getAllByRole("separator").map(el => el.getAttribute("aria-controls"));
  expect(new Set(ids).size).toBe(2);
  expect(document.querySelector("img")).toBeNull();
  await userEvent.setup().click(screen.getAllByRole("button")[0]);
  expect(change).toHaveBeenCalledWith({ ["__proto__"]: 0, constructor: 100 });
});

test("balances omitted values at both bounds and rejects an impossible expansion", async () => {
  const change = vi.fn();
  const ui = render(<ResizablePanel panels={[{ ...left, max: 0 }, right]}
    onSizesChange={change} />);
  await userEvent.setup().click(screen.getByRole("button", { name: "목록 펼치기" }));
  expect(screen.getByRole("status").textContent).toContain("펼칠 수 없습니다");
  expect(change).not.toHaveBeenCalled();
  ui.unmount();
  render(<ResizablePanel panels={[{ ...left, min: 70 }, right]}
    initialSizes={folded} onSizesChange={change} />);
  await userEvent.setup().click(screen.getByRole("button"));
  expect(change).toHaveBeenCalledWith({ a: 70, b: 30 });
});

test("retains ID-based history through reordering, and starts fresh for new IDs", async () => {
  const user = userEvent.setup();
  const change = vi.fn();
  const ui = render(<ResizablePanel panels={pair} initialSizes={{ a: 30, b: 70 }} onSizesChange={change} />);
  await user.click(screen.getByRole("button"));
  ui.rerender(<ResizablePanel panels={[right, left]} onSizesChange={change} />);
  await user.click(screen.getByRole("button"));
  expect(change.mock.calls).toEqual([[folded], [{ a: 30, b: 70 }]]);
  ui.rerender(<ResizablePanel panels={[left, { ...right, id: "d" }]} onSizesChange={change} />);
  expect(screen.getByRole("separator").getAttribute("aria-valuenow")).toBe("50");
  expect(change).toHaveBeenCalledTimes(2);
});

test("keeps fractional totals valid and responds to new limits without emitting", async () => {
  const changes: Sizes[] = [];
  const record = (s: Sizes) => changes.push(s);
  const panels = [left, right, { ...right, id: "c" }];
  const ui = render(<ResizablePanel panels={panels} onSizesChange={record} />);
  const first = screen.getAllByRole("separator")[0];
  first.focus();
  await userEvent.setup().keyboard("{ArrowRight}");
  expect(changes[0].a).toBeCloseTo(100 / 3 + 5, 2);
  expect(Object.values(changes[0]).reduce((a, b) => a + b)).toBeCloseTo(100, 8);
  ui.rerender(<ResizablePanel panels={[{ ...left, min: 55 }, right, panels[2]]} onSizesChange={record} />);
  expect(first.getAttribute("aria-valuenow")).toBe("55");
  expect(changes).toHaveLength(1);
});

test("resizes an uncollapsible pair to its ordinary minimum without a toggle", async () => {
  const user = userEvent.setup();
  const change = vi.fn();
  render(<ResizablePanel panels={[{ ...left, collapsible: false, min: 10 }, right]}
    onSizesChange={change} />);
  expect(screen.queryByRole("button")).toBeNull();
  const separator = screen.getByRole("separator");
  separator.focus();
  await user.keyboard("{Home}{Home}{Enter}");
  expect(change.mock.calls).toEqual([[{ a: 10, b: 90 }]]);
});

test.each([true, false])("hands off focus only from externally hidden content (toggle %s)", collapsible => {
  const panels = [{ ...left, collapsible, content: <input aria-label="작업" /> }, right];
  const view = (a: number) => <>
    <button>외부</button>
    <ResizablePanel panels={panels} sizes={{ a, b: 100 - a }} />
  </>;
  const ui = render(view(30));
  const outside = screen.getByRole("button", { name: "외부" });
  screen.getByRole("textbox").focus();
  ui.rerender(view(0));
  expect(document.activeElement).toBe(collapsible
    ? screen.getByRole("button", { name: "목록 펼치기" }) : screen.getByRole("separator"));
  ui.rerender(view(30));
  outside.focus();
  ui.rerender(view(0));
  expect(document.activeElement).toBe(outside);
});

test("announces the engine's actual rounded thirds without replacing the original map", () => {
  const handle = vi.fn(() => null);
  const changed = vi.fn();
  render(<ResizablePanel panels={[left, right, { ...right, id: "c" }]}
    renderHandle={handle} onSizesChange={changed} />);
  for (const separator of screen.getAllByRole("separator")) {
    expect(separator.getAttribute("aria-valuetext")).toBe(separator.getAttribute("aria-valuenow") + "%");
  }
  expect(handle).toHaveBeenCalledWith(expect.objectContaining({
    sizes: { a: 100 / 3, b: 100 / 3, c: 100 / 3 },
  }));
  expect(changed).not.toHaveBeenCalled();
});

test("prevents focus on content rounded to zero and reports impossible expansion", async () => {
  const change = vi.fn();
  render(<ResizablePanel panels={[{ ...left, min: 0.0004, max: 0.0004,
    content: <input aria-label="작업" /> }, right]} sizes={{ a: 0.0004, b: 99.9996 }}
    onSizesChange={change} />);
  expect(screen.queryByRole("textbox")).toBeNull();
  const button = screen.getByRole("button", { name: "목록 펼치기" });
  await userEvent.setup().click(button);
  expect(screen.getByRole("status").textContent).toContain("제한");
  expect(change).not.toHaveBeenCalled();
});

test("anchors the prefix on Home/End and steps across a collapsed sibling in both directions", async () => {
  const change = vi.fn();
  render(<ResizablePanel panels={[left, right, { ...left, id: "c", min: 25 }]}
    initialSizes={{ a: 45, b: 30, c: 25 }} onSizesChange={change} />);
  const second = screen.getAllByRole("separator")[1];
  second.focus();
  await userEvent.setup().keyboard("{ArrowRight}{ArrowLeft}{Home}{Home}{End}{End}");
  expect(change.mock.calls).toEqual([
    [{ a: 45, b: 55, c: 0 }], [{ a: 45, b: 30, c: 25 }],
    [{ a: 45, b: 0, c: 55 }], [{ a: 45, b: 55, c: 0 }],
  ]);
  expect(document.activeElement).toBe(second);
});

test("does not move a fixed separator or send a proposal rejected by the limits", async () => {
  const change = vi.fn();
  render(<ResizablePanel panels={[left, { ...right, min: 30, max: 30 }, { ...left, id: "c" }]}
    sizes={{ a: 40, b: 30, c: 30 }} onSizesChange={change} />);
  const second = screen.getAllByRole("separator")[1];
  second.focus();
  await userEvent.setup().keyboard("{ArrowLeft}{ArrowRight}{Home}{End}");
  expect(change).not.toHaveBeenCalled();
  expect(second.getAttribute("aria-valuemin")).toBe("30");
  expect(second.getAttribute("aria-valuemax")).toBe("30");
});

test("a constraint on the primary prevents borrowing space from its predecessor", async () => {
  const change = vi.fn();
  render(<ResizablePanel panels={[left, { ...right, max: 45 }, { ...left, id: "c", min: 20 }]}
    sizes={{ a: 50, b: 30, c: 20 }} onSizesChange={change} />);
  const second = screen.getAllByRole("separator")[1];
  second.focus();
  await userEvent.setup().keyboard("{ArrowRight}{End}");
  expect(change).not.toHaveBeenCalled();
  expect(second.getAttribute("aria-valuemax")).toBe("30");
});

test("Home stops at the expanded minimum when the opposite side cannot take a full collapse", async () => {
  const change = vi.fn();
  render(<ResizablePanel panels={[{ ...left, min: 30 }, { ...right, max: 80 }]}
    initialSizes={{ a: 60, b: 40 }} onSizesChange={change} />);
  const separator = screen.getByRole("separator");
  expect(separator.getAttribute("aria-valuemin")).toBe("30");
  separator.focus();
  await userEvent.setup().keyboard("{Home}{Home}");
  expect(change.mock.calls).toEqual([[{ a: 30, b: 70 }]]);
});

test("restores the effective range after the host relaxes the middle panel limit", async () => {
  const change = vi.fn();
  const view = (max: number) => <ResizablePanel
    panels={[left, { ...right, max }, { ...left, id: "c", min: 20 }]}
    sizes={{ a: 50, b: 30, c: 20 }} onSizesChange={change} />;
  const ui = render(view(45));
  const separator = screen.getAllByRole("separator")[1];
  expect(separator.getAttribute("aria-valuemax")).toBe("30");
  ui.rerender(view(50));
  expect(separator.getAttribute("aria-valuemax")).toBe("50");
  separator.focus();
  await userEvent.setup().keyboard("{End}");
  expect(change.mock.calls).toEqual([[{ a: 50, b: 50, c: 0 }]]);
  expect(separator.getAttribute("aria-valuenow")).toBe("30");
});

test.each([
  { start: [60, 40, 0], a: 30, b: { max: 55 }, c: { min: 25, max: 30 },
    home: { a: 30, b: 45, c: 25 }, end: 100 },
  { start: [60, 0, 40], a: 40, b: { min: 30, collapsible: true }, c: { min: 0 },
    home: { a: 0, b: 60, c: 40 }, end: 100 },
  { start: [50, 0, 50], a: 40, b: { min: 20, max: 30, collapsible: true },
    c: { min: 40, max: 65 }, home: { a: 40, b: 0, c: 60 }, end: 60 },
  { start: [80, 20, 0], a: 15, b: { max: 70 }, c: { min: 20, max: 25 },
    home: { a: 15, b: 65, c: 20 }, end: 80 },
])("reserves space across collapse gaps from $start", async ({ start, a, b, c, home, end }) => {
  const changes = vi.fn();
  const panels = [{ ...left, min: a, max: start[0] === 80 ? 80 : 100 }, { ...right, ...b },
    { ...right, id: "c", ...c, collapsible: start[2] === 0 }];
  render(<ResizablePanel panels={panels} initialSizes={{ a: start[0], b: start[1], c: start[2] }}
    onSizesChange={changes} />);
  const separator = screen.getAllByRole("separator")[0];
  separator.focus();
  const user = userEvent.setup();
  expect(separator.getAttribute("aria-valuemin")).toBe(String(home.a));
  expect(separator.getAttribute("aria-valuemax")).toBe(String(end));
  await user.keyboard("{Home}{Home}");
  expect(changes.mock.calls).toEqual([[home]]);
  await user.keyboard("{End}{End}");
  expect(changes).toHaveBeenCalledTimes(2);
  expect(changes.mock.calls[1][0].a).toBe(end);
});

test("arrows progress through open ranges and cross a gap without losing the next step", async () => {
  const changes: Sizes[] = [];
  render(<ResizablePanel panels={[{ ...left, min: 40 }, { ...right, min: 30, collapsible: true },
    { ...right, id: "c" }]} initialSizes={{ a: 60, b: 0, c: 40 }}
    onSizesChange={next => changes.push(next)} />);
  screen.getAllByRole("separator")[0].focus();
  await userEvent.setup().keyboard("{ArrowLeft>5/}{ArrowRight>5/}");
  expect(changes.map(next => next.a)).toEqual([55, 50, 45, 40, 0, 40, 45, 50, 55, 60]);
  expect(changes[0]).toEqual({ a: 55, b: 0, c: 45 });
});

test("moves past two fixed collapse gaps and keeps all earlier panels unchanged", async () => {
  const changes: Sizes[] = [];
  render(<ResizablePanel panels={[left, right,
    { ...left, id: "c", min: 20, max: 20 }, { ...left, id: "d", min: 35, max: 35 }]}
    initialSizes={{ a: 30, b: 70, c: 0, d: 0 }} onSizesChange={next => changes.push(next)} />);
  const second = screen.getAllByRole("separator")[1];
  second.focus();
  expect(second.getAttribute("aria-valuemin")).toBe("15");
  await userEvent.setup().keyboard("{ArrowLeft>3/}{Home}{ArrowRight>3/}{End}");
  expect(changes.map(next => next.b)).toEqual([50, 35, 15, 35, 50, 70]);
  expect(changes.every(next => next.a === 30 && [0, 20].includes(next.c) &&
    [0, 35].includes(next.d) && next.b + next.c + next.d === 70)).toBe(true);
});

test("a decimal rounding residue is not an intervening keyboard position", async () => {
  const changes = vi.fn();
  render(<ResizablePanel panels={[left, { ...right, min: 89.8, collapsible: true }]}
    initialSizes={{ a: 10.2, b: 89.8 }} onSizesChange={changes} />);
  screen.getByRole("separator").focus();
  await userEvent.setup().keyboard("{ArrowRight}{ArrowLeft}");
  expect(changes).toHaveBeenCalledTimes(2);
  expect(changes.mock.calls[0][0]).toEqual({ a: 100, b: 0 });
  expect(changes.mock.calls[1][0].a).toBeCloseTo(10.2, 8);
  expect(changes.mock.calls[1][0].b).toBe(89.8);
});

test("keeps exact controlled sizes across replacement and key input with 22 closed panes", async () => {
  vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(1280);
  const panels = [right, ...Array.from({ length: 22 }, (_, i) => {
    const size = 1 + 2 ** i / 2 ** 24;
    return { ...left, id: String(i), min: size, max: size };
  })];
  const change = vi.fn();
  const closed = Object.fromEntries(panels.map(({ id }) => [id, id === right.id ? 100 : 0]));
  const view = (sizes: Sizes) => <ResizablePanel panels={panels} sizes={sizes} onSizesChange={change} />;
  const ui = render(view(closed));
  const first = screen.getAllByRole("separator")[0];
  const user = userEvent.setup();
  first.focus();
  await user.keyboard("{ArrowLeft}");
  const next = change.mock.calls[0][0];
  expect(next.b).toBe(95 - 31 / 2 ** 24);
  expect(first.getAttribute("aria-valuenow")).toBe("100");
  ui.rerender(view(next));
  ui.rerender(view(closed));
  expect(change).toHaveBeenCalledTimes(1);
  expect(document.activeElement).toBe(first);
  await user.keyboard("{ArrowLeft}");
  expect(change.mock.calls[1][0]).toEqual(next);
});
