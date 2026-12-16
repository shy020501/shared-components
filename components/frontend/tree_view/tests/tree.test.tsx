import { StrictMode } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { TreeView, type TreeViewProps } from "@shared-components/tree-view";

afterEach(cleanup);
interface Entry { key: string; children?: Entry[]; title?: string }
const nodes: Entry[] = [
  { key: "a", children: [{ key: "b", children: [{ key: "c", title: "Cat" }] }, { key: "d" }] },
  { key: "e", children: [{ key: "f", title: "Caterpillar" }] },
];
const defaults: TreeViewProps<Entry> = {
  nodes, label: "폴더", getId: x => x.key, getLabel: x => x.title ?? x.key,
  getChildren: x => x.children ?? [], expanded: [], selected: [],
  onExpandedChange: vi.fn(), onSelectionChange: vi.fn(),
};
afterEach(() => { vi.clearAllMocks(); });
const view = (p: Partial<TreeViewProps<Entry>> = {}) => <TreeView {...defaults} {...p} />;
const item = (name: string) => screen.getByRole("treeitem", { name });
const tree = () => screen.getByRole("tree", { name: "폴더" });
const names = () => screen.queryAllByRole("treeitem").map(el => el.getAttribute("aria-label"));
const selected = (name: string) => item(name).getAttribute("aria-selected");

it("requests single changes and waits for host acceptance", async () => {
  const user = userEvent.setup();
  const { rerender } = render(view());
  expect(names()).toEqual(["a", "e"]);
  await user.click(screen.getAllByText("▸")[0]);
  expect(defaults.onExpandedChange).toHaveBeenCalledExactlyOnceWith(["a"]);
  expect(defaults.onSelectionChange).not.toHaveBeenCalled();
  expect(names()).toEqual(["a", "e"]);
  rerender(view({ expanded: ["a"], selected: ["a"] }));
  await user.click(item("b"));
  expect(defaults.onSelectionChange).toHaveBeenCalledExactlyOnceWith(["b"]);
  expect(selected("b")).toBe("false");
  expect(selected("a")).toBe("true");
  rerender(view({ expanded: ["a"], selected: ["b"] }));
  expect(selected("b")).toBe("true");
  expect(selected("a")).toBe("false");
});

it("toggles only the clicked branch and keeps selection and keyboard behavior", async () => {
  const user = userEvent.setup();
  const p = { expandOnClick: true, expanded: ["a"], selected: ["d"],
    renderNode: ({ node }: { node: Entry }) => <strong>{node.key}</strong> };
  const { rerender } = render(view(p));
  await user.click(screen.getByText("b"));
  expect(defaults.onExpandedChange).toHaveBeenCalledExactlyOnceWith(["a", "b"]);
  expect(defaults.onSelectionChange).not.toHaveBeenCalled();
  expect(item("b").getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement).toBe(item("b"));
  rerender(view({ ...p, expanded: ["a", "b"] }));
  await user.click(screen.getByText("c"));
  expect(defaults.onSelectionChange).toHaveBeenCalledExactlyOnceWith(["c"]);
  await user.click(item("b").firstElementChild!);
  await user.click(screen.getAllByText("▾")[1]);
  expect(vi.mocked(defaults.onExpandedChange).mock.calls).toEqual([[["a", "b"]], [["a"]], [["a"]]]);
  expect(selected("d")).toBe("true");
  await user.keyboard("{Enter} ");
  expect(vi.mocked(defaults.onSelectionChange).mock.calls).toEqual([[["c"]], [["b"]], [["b"]]]);
  expect(defaults.onExpandedChange).toHaveBeenCalledTimes(3);
});

it("blocks disabled branches and lets users select search ancestors with expandOnClick", async () => {
  const user = userEvent.setup();
  const { rerender } = render(view({ expandOnClick: true, isDisabled: () => true }));
  await user.click(screen.getByText("a"));
  expect(defaults.onSelectionChange).not.toHaveBeenCalled();
  rerender(view({ expandOnClick: true, query: "Cat", multiple: true, selected: ["c"] }));
  await user.click(screen.getByText("a"));
  expect(defaults.onSelectionChange).toHaveBeenCalledExactlyOnceWith(["c", "a"]);
  expect(defaults.onExpandedChange).not.toHaveBeenCalled();
});

it("toggles independently, preserving stale IDs, input order and immutable arrays", async () => {
  const user = userEvent.setup();
  const p = { multiple: true, selected: Object.freeze(["missing", "a"]), expanded: Object.freeze(["old", "a"]) };
  const { rerender } = render(view(p));
  expect(tree().getAttribute("aria-multiselectable")).toBe("true");
  expect(selected("b")).toBe("false");
  await user.click(screen.getByText("b"));
  rerender(view({ ...p, selected: ["missing", "a", "b"] }));
  await user.click(screen.getByText("a"));
  await user.keyboard("{ArrowLeft}");
  expect(vi.mocked(defaults.onSelectionChange).mock.calls).toEqual([[["missing", "a", "b"]], [["missing", "b"]]]);
  expect(defaults.onExpandedChange).toHaveBeenCalledExactlyOnceWith(["old"]);
});

it("keeps disabled nodes discoverable but blocks disclosure and selection", async () => {
  const user = userEvent.setup();
  const p = { isDisabled: (x: Entry) => x.key === "a" };
  const { rerender } = render(view(p));
  await user.tab();
  expect(document.activeElement).toBe(item("a"));
  expect(item("a").getAttribute("aria-disabled")).toBe("true");
  await user.keyboard("{ArrowRight}{Enter} ");
  await user.click(screen.getAllByText("▸")[0]);
  await user.click(item("a"));
  rerender(view({ ...p, expanded: ["a"] }));
  await user.keyboard("{ArrowLeft}{ArrowRight}");
  expect(document.activeElement).toBe(item("b"));
  expect(defaults.onExpandedChange).not.toHaveBeenCalled();
  expect(defaults.onSelectionChange).not.toHaveBeenCalled();
  await user.keyboard(" ");
  expect(defaults.onSelectionChange).toHaveBeenCalledExactlyOnceWith(["b"]);
});

it("filters paths temporarily in original order, including matches under closed ancestors", async () => {
  const user = userEvent.setup();
  const p = { expanded: ["a"], selected: ["d"] };
  const { rerender } = render(view(p));
  rerender(view({ ...p, query: "AT" }));
  expect(names()).toEqual(["a", "b", "Cat", "e", "Caterpillar"]);
  expect(item("Cat").getAttribute("aria-expanded")).toBeNull();
  await user.click(screen.getAllByText("▾")[0]);
  await user.keyboard("{ArrowRight}{ArrowLeft}");
  expect(document.activeElement).toBe(item("a"));
  rerender(view({ ...p, query: "a", filter: (x, q) => x.key === q }));
  expect(names()).toEqual(["a"]);
  expect(item("a").hasAttribute("aria-expanded")).toBe(false);
  rerender(view({ ...p, query: "none" }));
  expect(screen.getByRole("status").textContent).toContain("검색");
  expect(document.activeElement).toBe(tree());
  rerender(view(p));
  expect(names()).toEqual(["a", "b", "d", "e"]);
  expect(selected("d")).toBe("true");
  expect(defaults.onExpandedChange).not.toHaveBeenCalled();
  expect(defaults.onSelectionChange).not.toHaveBeenCalled();
});

it("navigates visible rows, preserves focus by ID and falls back within the tree", async () => {
  const user = userEvent.setup();
  const open = { expanded: ["a", "b"], selected: ["Cat-missing", "c"], multiple: true };
  const { rerender } = render(view(open));
  await user.tab();
  expect(document.activeElement).toBe(item("Cat"));
  await user.keyboard("{ArrowDown}{End}{ArrowDown}");
  expect(document.activeElement).toBe(item("e"));
  await user.keyboard("{Home}{ArrowUp}{ArrowRight}{ArrowRight}");
  expect(document.activeElement).toBe(item("Cat"));
  rerender(view({ ...open, nodes: [...nodes].reverse() }));
  expect(document.activeElement).toBe(item("Cat"));
  rerender(view({ ...open, nodes: [{ key: "a", children: [{ key: "b", title: "renamed" }] }] }));
  expect(document.activeElement).toBe(item("renamed"));
  rerender(view({ expanded: [] }));
  expect(document.activeElement).toBe(item("a"));
  rerender(view({ nodes: [{ key: "new" }] }));
  expect(document.activeElement).toBe(item("new"));
  rerender(view({ nodes: [] }));
  expect(document.activeElement).toBe(tree());
  expect(screen.getByRole("status").textContent).toContain("항목");
  rerender(view());
  expect(document.activeElement).toBe(item("a"));
  expect(defaults.onSelectionChange).not.toHaveBeenCalled();
});

it("does not steal focus or react to composition, modified or repeated selection keys", async () => {
  const user = userEvent.setup();
  const show = (expanded: string[]) => <><input />{view({ expanded })}</>;
  const { rerender } = render(show(["a"]));
  await user.tab();
  await user.tab();
  await user.keyboard("{ArrowDown}");
  for (const options of [{ isComposing: true }, { repeat: true }, { metaKey: true }]) {
    fireEvent.keyDown(item("b"), { key: "Enter", ...options });
  }
  expect(defaults.onSelectionChange).not.toHaveBeenCalled();
  await user.tab({ shift: true });
  rerender(show([]));
  expect(document.activeElement).toBe(screen.getByRole("textbox"));
  await user.tab();
  expect(document.activeElement).toBe(item("a"));
});

it("preserves accessible names and exposes actual visible state to a replacement renderer", () => {
  const { rerender } = render(view({ expanded: ["a"], selected: ["b"], className: "host",
    isDisabled: x => x.key === "a",
    renderNode: ({ node, level, expanded, selected, disabled }) =>
      <strong>{[node.key, level, expanded, selected, disabled].join("/")}</strong> }));
  expect(tree().classList.contains("host")).toBe(true);
  expect(screen.getByText("a/1/true/false/true")).toBeTruthy();
  expect(screen.getByText("b/2/false/true/false")).toBeTruthy();
  expect(item("b").parentElement?.getAttribute("role")).toBe("group");
  expect(item("b").getAttribute("aria-level")).toBe("2");
  rerender(view({ nodes: [{ key: "__proto__", title: "<img src=x>" }, { key: "constructor" }] }));
  expect(item("<img src=x>").querySelector("img")).toBeNull();
});

const cyclic: Entry = { key: "loop" };
cyclic.children = [{ key: "child", children: [cyclic] }];
const invalid: Partial<TreeViewProps<Entry>>[] = [
  { nodes: [cyclic] }, { nodes: [...nodes, { key: "c" }] }, { nodes: [{ key: " " }] },
  { getLabel: () => "" }, { getChildren: () => null! }, { getId: () => 1 as never },
  { isDisabled: () => "no" as never }, { filter: () => 1 as never },
  { getLabel: () => { throw Error("secret"); } }, { nodes: null! }, { nodes: Array(1) },
];
it.each(invalid)("blocks malformed input %# even in hidden branches and recovers", async bad => {
  const user = userEvent.setup();
  const { rerender } = render(view({ query: "hidden", ...bad }));
  expect(screen.getByRole("alert").textContent).toBe("트리 데이터를 확인하세요.");
  expect(names()).toEqual([]);
  await user.tab();
  await user.keyboard("{Enter} {ArrowRight}");
  expect(defaults.onExpandedChange).not.toHaveBeenCalled();
  expect(defaults.onSelectionChange).not.toHaveBeenCalled();
  rerender(view());
  expect(document.activeElement).toBe(item("a"));
});

it.each([{ label: " " }, { selected: ["x", "y"] }, { expanded: ["x", "x"] },
  { query: 1 }, { isDisabled: false }, { multiple: 0 }, { expandOnClick: "false" }, { renderNode: null },
  { getId: null }, { className: [] }, { onSelectionChange: undefined }, { selected: [""] }])(
  "rejects invalid configuration %# before extraction", options => {
    const getId = vi.fn(defaults.getId);
    expect(() => render(view({ getId, ...options } as Partial<TreeViewProps<Entry>>))).toThrow(TypeError);
    expect(getId).not.toHaveBeenCalled();
  });

it("detects a deeply buried cycle without recursion", () => {
  let node = cyclic;
  for (let i = 0; i < 12000; i++) node = { key: String(i), children: [node] };
  render(view({ nodes: [node] }));
  expect(screen.getByRole("alert")).toBeTruthy();
});

it("releases detached rows and starts with one tab stop on every mount", async () => {
  const user = userEvent.setup();
  for (let i = 0; i < 3; i++) {
    const { unmount } = render(<StrictMode>{view()}</StrictMode>);
    await user.tab();
    await user.keyboard("{End}");
    const old = item("e");
    expect(old.tabIndex).toBe(0);
    expect(tree().querySelectorAll('[tabindex="0"]')).toHaveLength(1);
    unmount();
    expect(old.isConnected).toBe(false);
    fireEvent.click(old);
  }
  expect(defaults.onSelectionChange).not.toHaveBeenCalled();
});

it("follows a moved item's new ancestors and preserves focus on a visible move", async () => {
  const user = userEvent.setup();
  const { rerender } = render(view({ expanded: ["a", "b"], selected: ["c"] }));
  await user.tab();
  expect(document.activeElement).toBe(item("Cat"));
  const moved = [{ key: "a" }, { key: "e", children: [{ key: "c", title: "Moved" }] }];
  rerender(view({ nodes: moved, expanded: ["e"] }));
  expect(document.activeElement).toBe(item("Moved"));
  rerender(view({ nodes: [{ key: "x" }, { key: "y", children: [{ key: "c" }] }] }));
  expect(document.activeElement).toBe(item("y"));
  expect(defaults.onSelectionChange).not.toHaveBeenCalled();
});

it("keeps focus and selection independent across two instances using the same IDs", async () => {
  const user = userEvent.setup();
  const screenPair = (empty: boolean) => <>{view({ nodes: empty ? [] : nodes })}{view({ label: "다른 트리" })}</>;
  const { rerender } = render(screenPair(false));
  await user.tab();
  await user.tab();
  const second = screen.getByRole("tree", { name: "다른 트리" });
  expect(second.contains(document.activeElement)).toBe(true);
  rerender(screenPair(true));
  expect(second.contains(document.activeElement)).toBe(true);
  await user.keyboard("{Enter}");
  expect(defaults.onSelectionChange).toHaveBeenCalledExactlyOnceWith(["a"]);
});

it("selects a match without dropping hidden selections or requesting expansion", async () => {
  const user = userEvent.setup();
  const { rerender } = render(view({ multiple: true, selected: ["e"], query: "Cat" }));
  await user.click(screen.getByText("Cat"));
  expect(defaults.onSelectionChange).toHaveBeenCalledExactlyOnceWith(["e", "c"]);
  expect(selected("Cat")).toBe("false");
  rerender(view({ multiple: true, selected: ["e", "c"], expanded: ["a", "b"] }));
  expect(selected("Cat")).toBe("true");
  expect(selected("e")).toBe("true");
  expect(defaults.onExpandedChange).not.toHaveBeenCalled();
});

it("updates the first tab stop until entry, then remembers navigation independently of selection", async () => {
  const user = userEvent.setup();
  const show = (options: Partial<TreeViewProps<Entry>>) => <><input />{view(options)}</>;
  const { rerender } = render(show({ nodes: [], selected: ["c"] }));
  await user.tab();
  rerender(show({ selected: ["c", "e"], multiple: true }));
  expect(item("e").tabIndex).toBe(0);
  rerender(show({ selected: ["e", "c"], multiple: true, expanded: ["a", "b"] }));
  expect(item("Cat").tabIndex).toBe(0);
  expect(document.activeElement).toBe(screen.getByRole("textbox"));
  await user.tab();
  expect(document.activeElement).toBe(item("Cat"));
  await user.keyboard("{ArrowDown}");
  await user.tab({ shift: true });
  rerender(show({ selected: ["e"], expanded: ["a"] }));
  await user.tab();
  expect(document.activeElement).toBe(item("d"));
});

it("keeps one live region outside the tree and associates empty and invalid messages", () => {
  const messages = { empty: "Empty", invalid: "<b>Invalid</b>" };
  const { rerender } = render(view({ messages }));
  const status = screen.getByRole("status");
  expect(tree().contains(status)).toBe(false);
  expect(status.textContent).toBe("");
  expect(tree().hasAttribute("aria-describedby")).toBe(false);
  rerender(view({ messages, nodes: [] }));
  expect(status.textContent).toBe("Empty");
  expect(tree().getAttribute("aria-describedby")).toBe(status.id);
  rerender(view({ messages, query: "missing" }));
  expect(status.textContent).toBe("검색 결과가 없습니다.");
  rerender(view({ messages: { noResults: "No match" }, query: "missing" }));
  expect(status.textContent).toBe("No match");
  rerender(view({ messages, nodes: [cyclic] }));
  const alert = screen.getByRole("alert");
  expect(alert.textContent).toBe("<b>Invalid</b>");
  expect(alert.childElementCount).toBe(0);
  expect(tree().getAttribute("aria-describedby")).toBe(alert.id);
  expect(status.textContent).toBe("");
  rerender(view());
  expect(screen.getByRole("status")).toBe(status);
  expect(screen.queryByRole("alert")).toBeNull();
  expect(tree().hasAttribute("aria-describedby")).toBe(false);
});

it.each([null, false, [], "text", { empty: " " }, { invalid: null }, { noResults: 2 }])(
  "rejects invalid message configuration %# before reading data", messages => {
    const getId = vi.fn(defaults.getId);
    expect(() => render(view({ getId, messages: messages as never }))).toThrow(TypeError);
    expect(getId).not.toHaveBeenCalled();
  });
