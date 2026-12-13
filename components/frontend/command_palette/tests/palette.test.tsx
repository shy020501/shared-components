import { StrictMode } from "react";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CommandPalette, type Command, type CommandPaletteProps } from "@shared-components/command-palette";

// jsdom has no modal implementation. Native focus and inertness are tested in Chrome.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});
afterEach(cleanup);

const item = (props: Partial<Command> = {}): Command => ({
  id: "one", label: "Page One", run: vi.fn(), ...props,
});
const trigger = () => screen.getByRole("button", { name: "명령 열기" });
const box = () => screen.getByRole("combobox");
const option = (name: string) => screen.getByRole("option", { name });
function active() {
  return document.getElementById(box().getAttribute("aria-activedescendant") ?? "");
}
function mount(props: CommandPaletteProps) {
  const user = userEvent.setup();
  const view = render(<StrictMode><CommandPalette {...props} /></StrictMode>);
  return {
    ...view, user,
    update: (next: CommandPaletteProps) =>
      view.rerender(<StrictMode><CommandPalette {...next} /></StrictMode>),
  };
}
function deferred() {
  let resolve!: () => void, reject!: (reason: Error) => void;
  const promise = new Promise<void>((ok, fail) => { resolve = ok; reject = fail; });
  return { run: vi.fn((_signal: AbortSignal) => promise), resolve, reject };
}

test("closed initially, preserves order and matches name and keyword substrings", async () => {
  const first = item({ id: " %", keywords: ["HOME"], group: "A" });
  const second = item({ id: "two", label: "Back", group: "B", disabled: true });
  const third = item({ id: "%20%", label: "Next", group: "A" });
  const { user } = mount({ commands: Object.freeze([first, second, third]) });
  expect(screen.queryByRole("dialog")).toBeNull();
  await user.click(trigger());
  expect(document.activeElement).toBe(box());
  expect(screen.getAllByRole("option").map(el => el.textContent)).toEqual(["Page One", "Back", "Next"]);
  expect(screen.getAllByRole("group", { name: "A" })).toHaveLength(2);
  expect(active()).toBe(option("Page One"));
  await user.keyboard("{ArrowUp}");
  expect(active()).toBe(option("Next"));
  await user.keyboard("{ArrowDown}{ArrowDown}");
  expect(active()).toBe(option("Next"));
  await user.type(box(), "oM");
  expect(screen.getAllByRole("option")).toEqual([option("Page One")]);
  await user.clear(box());
  await user.type(box(), "AC");
  expect(active()).toBeNull();
  expect(screen.getByRole("status").textContent).toContain("실행 가능한 명령 없음");
  await user.click(option("Back"));
  await user.keyboard("{Enter}z{ArrowDown}{Enter}");
  expect(screen.getByRole("status").textContent).toBe("검색 결과 없음");
  for (const c of [first, second, third]) expect(c.run).not.toHaveBeenCalled();
  await user.keyboard("{Escape}");
  expect(document.activeElement).toBe(trigger());
  await user.click(trigger());
  expect((box() as HTMLInputElement).value).toBe("");
  await user.keyboard("{Enter}");
  expect(first.run).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("custom filter and non-interactive slots keep names and pending state", async () => {
  const job = deferred();
  const search = vi.fn((command: Command, query: string) => command.id === query);
  const { user } = mount({
    commands: [item({ group: "G", disabled: true }), item({ group: "G", id: "x", label: "Go", run: job.run })],
    className: "theme", search,
    renderGroup: ({ group, count }) => <strong>{group}/{count}</strong>,
    renderCommand: ({ command, active, disabled, pending }) =>
      <span>{command.id}{active && "*"}{disabled && "-"}{pending && "!"}</span>,
  });
  expect(trigger().closest(".theme")).toBeTruthy();
  await user.click(trigger());
  expect(search).not.toHaveBeenCalled();
  expect(screen.getByText("G/2")).toBeTruthy();
  expect(option("Page One").textContent).toBe("one-");
  await user.type(box(), "x");
  expect(search.mock.calls.map(([cmd, q]) => [cmd.id, q])).toEqual([
    ["one", "x"], ["x", "x"], ["one", "x"], ["x", "x"], // StrictMode
  ]);
  expect(screen.getByText("G/1")).toBeTruthy();
  expect(active()).toBe(option("Go"));
  await user.click(option("Go"));
  expect(option("Go").textContent).toBe("x*!");
  expect(job.run).toHaveBeenCalledTimes(1);
  await act(async () => job.resolve());
  expect(job.run.mock.calls[0][0].aborted).toBe(false);
  expect(document.activeElement).toBe(trigger());
});

test("active identity follows reordering, deletion and the latest callback", async () => {
  const first = item();
  const next = item({ id: "two", label: "Next" });
  const replacement = item({ label: "Replacement" });
  const { user, update } = mount({ commands: [first, next] });
  await user.click(trigger());
  update({ commands: [next, first] });
  expect(active()).toBe(option("Page One"));
  update({ commands: [next] });
  expect(active()).toBe(option("Next"));
  update({ commands: [] });
  expect(active()).toBeNull();
  await user.keyboard("{Enter}");
  update({ commands: [first] });
  update({ commands: [replacement] });
  await user.keyboard("{Enter}");
  expect(first.run).not.toHaveBeenCalled();
  expect(next.run).not.toHaveBeenCalled();
  expect(replacement.run).toHaveBeenCalledTimes(1);
});

test("locks across callback changes and key repeats, redacts rejection and allows explicit retry", async () => {
  const job = deferred();
  const first = item({ run: job.run });
  const next = item({ revision: 0 });
  const { user, update } = mount({ commands: [first] });
  await user.click(trigger());
  fireEvent.keyDown(box(), { key: "Enter", repeat: true });
  expect(job.run).not.toHaveBeenCalled();
  await user.keyboard("{Enter}{Enter}");
  const other = item({ id: "two", label: "Other" });
  update({ commands: [next, other] });
  await user.click(option("Other"));
  expect(other.run).not.toHaveBeenCalled();
  await user.click(option("Page One"));
  await user.keyboard("{Enter}");
  expect(job.run).toHaveBeenCalledTimes(1);
  expect(job.run.mock.calls[0][0].aborted).toBe(false);
  expect(next.run).not.toHaveBeenCalled();
  await act(async () => job.reject(new Error("PRIVATE")));
  expect(screen.getByRole("alert").textContent).toContain("다시 시도");
  expect(document.body.textContent).not.toContain("PRIVATE");
  expect(next.run).not.toHaveBeenCalled();
  await user.keyboard("{Enter}");
  expect(next.run).toHaveBeenCalledTimes(1);
  expect(document.activeElement).toBe(trigger());
});

test("sync errors stay local and labels are plain text", async () => {
  const label = "<img src=x>";
  const run = vi.fn(() => { throw Error("SECRET"); });
  const { user } = mount({ commands: [item({ label, run })] });
  await user.click(trigger());
  expect(option(label).querySelector("img")).toBeNull();
  await user.keyboard("{Enter}");
  expect(screen.getByRole("alert").textContent).not.toContain("SECRET");
  expect(run).toHaveBeenCalledTimes(1);
});

test.each(["remove", "disable", "revision", "escape", "close", "unmount"])(
  "%s aborts, late rejection cannot clear a new lock or move focus",
  async action => {
    const old = deferred(), fresh = deferred();
    const first = item({ run: old.run });
    const { user, update, unmount } = mount({ commands: [first] });
    await user.click(trigger());
    await user.keyboard("{Enter}");
    const signal = old.run.mock.calls[0][0];
    const aborted = vi.fn();
    signal.addEventListener("abort", aborted);
    if (action === "unmount") unmount();
    if (action === "escape") await user.keyboard("{Escape}");
    if (action === "close") await user.click(screen.getByRole("button", { name: "닫기" }));
    if (action === "remove") update({ commands: [] });
    if (action === "disable") update({ commands: [{ ...first, disabled: true }] });
    if (action === "revision") update({ commands: [{ ...first, revision: "v2" }] });
    expect(aborted).toHaveBeenCalledTimes(1);
    expect(signal.aborted).toBe(true);
    if (action === "unmount") {
      await act(async () => old.reject(Error("late")));
      expect(screen.queryByRole("dialog")).toBeNull();
      return;
    }
    update({ commands: [item({ run: fresh.run })] });
    if (!screen.queryByRole("dialog")) await user.click(trigger());
    await user.keyboard("{Enter}");
    await act(async () => old.reject(Error("late")));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.activeElement).toBe(box());
    await user.keyboard("{Enter}");
    expect(fresh.run).toHaveBeenCalledTimes(1);
    await act(async () => fresh.resolve());
    expect(screen.queryByRole("dialog")).toBeNull();
  },
);

test("late success cannot close a revised command", async () => {
  const old = deferred();
  const { user, update } = mount({ commands: [item({ run: old.run })] });
  await user.click(trigger());
  await user.keyboard("{Enter}");
  update({ commands: [item({ revision: 1 })] });
  await act(async () => old.resolve());
  expect(document.activeElement).toBe(box());
  expect(screen.getByRole("listbox").getAttribute("aria-busy")).toBe("false");
});

test("only one binding handles a shortcut, configuration change removes old listener", async () => {
  const props = { commands: [item()] };
  const { user, update, unmount } = mount(props);
  const other = mount(props);
  const key = (init: KeyboardEventInit = {}) =>
    fireEvent.keyDown(document.body, { key: "K", ctrlKey: true, ...init });
  for (const init of [{ repeat: true }, { isComposing: true }, { keyCode: 229 },
    { shiftKey: true }, { altKey: true }, { metaKey: true }, { ctrlKey: false }]) {
    expect(key(init)).toBe(true);
  }
  document.body.addEventListener("keydown", e => e.preventDefault(), { once: true });
  key();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(key()).toBe(false);
  expect(screen.getAllByRole("dialog")).toHaveLength(1);
  await user.keyboard("{Escape}");
  other.unmount();
  update({ ...props, shortcut: { key: "p", meta: true, shift: true } });
  expect(key()).toBe(true);
  expect(key({ key: "P", ctrlKey: false, metaKey: true, shiftKey: true })).toBe(false);
  await user.keyboard("{Escape}");
  update({ ...props, shortcut: false });
  expect(key()).toBe(true);
  expect(key({ key: "P", ctrlKey: false, metaKey: true, shiftKey: true })).toBe(true);
  update(props);
  unmount();
  expect(key()).toBe(true);
});

test("Tab loops and composition cannot execute, move or close", async () => {
  const first = item();
  const { user } = mount({ commands: [first, item({ id: "other", label: "Other" })] });
  await user.click(trigger());
  await user.tab({ shift: true });
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "닫기" }));
  await user.tab();
  expect(document.activeElement).toBe(box());
  fireEvent.compositionStart(box());
  await user.keyboard("{ArrowDown}{Enter}{Escape}");
  fireEvent.compositionEnd(box());
  fireEvent.keyDown(box(), { key: "Enter", isComposing: true });
  expect(active()).toBe(option("Page One"));
  expect(first.run).not.toHaveBeenCalled();
});

test("native cancel and close also release a running command", async () => {
  const job = deferred();
  const { user } = mount({ commands: [item({ run: job.run })] });
  for (const type of ["cancel", "close"]) {
    await user.click(trigger());
    await user.keyboard("{Enter}");
    const dialog = screen.getByRole("dialog") as HTMLDialogElement;
    if (type === "close") dialog.close();
    fireEvent(dialog, new Event(type, { cancelable: type === "cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(job.run.mock.calls.at(-1)![0].aborted).toBe(true);
  }
  await act(async () => job.resolve());
  expect(job.run).toHaveBeenCalledTimes(2);
  expect(document.activeElement).toBe(trigger());
});

test.each([
  { commands: null }, { commands: [item(), item()] }, { commands: [item({ id: " " })] },
  { commands: [item({ label: "" })] }, { commands: [item({ keywords: [""] })] },
  { commands: [item({ revision: Infinity })] }, { commands: [item({ group: "" })] },
  { commands: [item({ run: undefined })] }, { commands: [{ ...item(), disabled: 1 }] },
  { shortcut: { key: "" } }, { shortcut: { key: "k", ctrl: "yes" } }, { shortcut: null },
  { search: 1 }, { renderGroup: true }, { renderCommand: "x" }, { className: {} },
])("rejects malformed static options %#", overrides => {
  const props = { commands: [], ...overrides } as unknown as CommandPaletteProps;
  expect(() => mount(props)).toThrow(TypeError);
  expect(screen.queryByRole("button")).toBeNull();
});

test.each(["throw", "invalid", "async", "catch", "revoked", "constructor", "species"])("search %s discards partial results and allows correction", async mode => {
  const first = item();
  const second = item({ id: "two", label: "Next" });
  const { user } = mount({
    commands: [first, second],
    search(command, query) {
      if (query === "x" && command === second) {
        if (mode === "throw") throw Error("HIDDEN");
        if (mode === "async") return Promise.reject(Error("HIDDEN")) as unknown as boolean;
        if (mode === "catch") {
          return Object.assign(Promise.reject(Error("HIDDEN")), {
            catch() { throw Error("HIDDEN"); },
          }) as unknown as boolean;
        }
        if (mode === "revoked") {
          const { proxy, revoke } = Proxy.revocable({}, {});
          revoke();
          return proxy as unknown as boolean;
        }
        if (mode === "constructor" || mode === "species") {
          const broken = { get() { throw Error("HIDDEN"); } };
          const property = mode === "constructor"
            ? broken : { value: Object.defineProperty({}, Symbol.species, broken) };
          return Object.defineProperty(Promise.resolve(), "constructor", property) as unknown as boolean;
        }
        return "HIDDEN" as unknown as boolean;
      }
      return true;
    },
  });
  await user.click(trigger());
  await user.keyboard("x{Enter}");
  expect(document.activeElement).toBe(box());
  expect(screen.getByRole("alert").textContent).toContain("검색");
  expect(document.body.textContent).not.toContain("HIDDEN");
  expect(screen.queryByRole("option")).toBeNull();
  expect(active()).toBeNull();
  expect(first.run).not.toHaveBeenCalled();
  expect(second.run).not.toHaveBeenCalled();
  await user.keyboard("y");
  expect(screen.queryByRole("alert")).toBeNull();
  expect(active()).toBe(option("Page One"));
  await user.keyboard("{Enter}");
  expect(first.run).toHaveBeenCalledTimes(1);
  expect(second.run).not.toHaveBeenCalled();
});

test.each(["remove", "disable", "revise", "navigate"])(
  "%s clears a retry prompt tied to the failed command", async action => {
    const run = vi.fn(async () => { throw Error("private"); });
    const first = item({ run });
    const other = item({ id: "two", label: "Other" });
    const { user, update } = mount({ commands: [first, other] });
    await user.click(trigger());
    await user.keyboard("{Enter}");
    expect(screen.getByRole("alert").textContent).toContain("다시 시도");
    update({ commands: [{ ...first, run: vi.fn(), revision: 0 }, other] });
    expect(screen.getByRole("alert")).toBeTruthy();
    if (action === "remove") update({ commands: [other] });
    if (action === "disable") update({ commands: [{ ...first, disabled: true }, other] });
    if (action === "revise") update({ commands: [{ ...first, revision: 1 }, other] });
    if (action === "navigate") await user.keyboard("{ArrowDown}");
    expect(screen.queryByRole("alert")).toBeNull();
    update({ commands: [first, other] });
    if (action !== "revise") await user.keyboard("{ArrowUp}");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(run).toHaveBeenCalledTimes(1);
    expect(other.run).not.toHaveBeenCalled();
  },
);

test.each(["navigate", "filter"])("%s cannot turn a late failure into a retry for another command", async change => {
  const job = deferred();
  const other = item({ id: "two", label: "Other" });
  const { user } = mount({ commands: [item({ run: job.run }), other] });
  await user.click(trigger());
  await user.keyboard("{Enter}");
  await user.keyboard(change === "navigate" ? "{ArrowDown}" : "other");
  await act(async () => job.reject(Error("private")));
  expect(active()).toBe(option("Other"));
  expect(screen.getByRole("alert").textContent).not.toContain("다시 시도");
  expect(job.run).toHaveBeenCalledTimes(1);
  expect(other.run).not.toHaveBeenCalled();
  await user.keyboard("{Enter}");
  expect(other.run).toHaveBeenCalledTimes(1);
  expect(job.run).toHaveBeenCalledTimes(1);
});
