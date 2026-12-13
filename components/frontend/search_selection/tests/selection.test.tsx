import { StrictMode, useState } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import {
  SearchSelection, useSearchSelection,
  type SearchSelectionProps, type SearchSelectionState,
} from "@shared-components/search-selection";

afterEach(cleanup);

type Team = { key: string; name: string };
const alpha = { key: "a", name: "Alpha" };
const beta = { key: "b", name: "Beta" };
const locked = { key: "c", name: "Closed" };
const items = Object.freeze([alpha, locked, beta]);
const base = {
  label: "팀", getId: (team: Team) => team.key, getLabel: (team: Team) => team.name,
  isDisabled: (team: Team) => team.key === "c",
  value: [] as Team[], onChange: (_: Team[]) => {},
};
const input = () => screen.getByRole("combobox", { name: "팀" });
const option = (name: string) => screen.getByRole("option", { name });
const remove = (name: string) => screen.getByRole("button", { name: name + " 제거" });
const status = () => screen.getByRole("status").textContent;
const active = () => document.getElementById(input().getAttribute("aria-activedescendant") ?? "");
const change = (value: string) => fireEvent.change(input(), { target: { value } });

function Picker({ multiple = false, initial = [] }: { multiple?: boolean; initial?: Team[] }) {
  const [value, setValue] = useState(initial);
  return <SearchSelection {...base} items={items} value={value} multiple={multiple} onChange={setValue} />;
}

test("single selection replaces by ID and can be cleared, with linked keyboard focus", async () => {
  const user = userEvent.setup();
  render(<Picker initial={[alpha]} />);
  await user.tab();
  expect(input().getAttribute("aria-controls")).toBe(screen.getByRole("listbox", { name: "팀" }).id);
  expect(option("Alpha").getAttribute("aria-selected")).toBe("true");
  await user.keyboard("{ArrowDown}{ArrowDown}");
  expect(active()).toBe(option("Beta"));
  await user.keyboard("{ArrowDown}");
  expect(active()).toBe(option("Alpha"));
  await user.keyboard("{ArrowUp}{Enter}");
  expect(remove("Beta")).toBeTruthy();
  expect(screen.getAllByRole("button")).toHaveLength(1);
  expect(document.activeElement).toBe(input());
  expect(active()).toBeNull();
  expect(screen.queryByRole("listbox")).toBeNull();
  await user.tab();
  await user.keyboard("{Enter}");
  expect(document.activeElement).toBe(input());
  expect(screen.queryByRole("button")).toBeNull();
});

test("multiple appends in order, rejects disabled and duplicate clicks, removes existing disabled", async () => {
  const user = userEvent.setup();
  render(<Picker multiple initial={[{ ...locked }, { ...beta }]} />);
  await user.click(input());
  await user.click(option("Closed"));
  expect(option("Closed").getAttribute("aria-disabled")).toBe("true");
  await user.click(option("Beta"));
  await user.click(input());
  await user.click(option("Alpha"));
  expect(screen.getAllByRole("button").map(b => b.getAttribute("aria-label")))
    .toEqual(["Closed 제거", "Beta 제거", "Alpha 제거"]);
  await user.click(remove("Closed"));
  expect(document.activeElement).toBe(input());
  await user.click(option("Closed"));
  expect(screen.getAllByRole("button")).toHaveLength(2);
});

test("host keeps control and candidate identity is independent of object and label", async () => {
  const onChange = vi.fn();
  const same = { ...beta, name: alpha.name };
  const value = Object.freeze([{ ...alpha, name: "Old" }]);
  render(<SearchSelection {...base} items={[same, alpha]} multiple value={value} onChange={onChange} />);
  const user = userEvent.setup();
  await user.click(input());
  const [first, second] = screen.getAllByRole("option");
  expect(second.getAttribute("aria-selected")).toBe("true");
  await user.click(second);
  expect(onChange).not.toHaveBeenCalled();
  await user.click(input());
  await user.click(first);
  expect(onChange.mock.calls).toEqual([[[...value, same]]]);
  expect(remove("Old")).toBeTruthy();
  expect(screen.getAllByRole("button")).toHaveLength(1);
});

test("substring, explicit filter, ID accessor and disabled predicate replace without stale focus", async () => {
  const props = { ...base, items, value: [beta], onChange: vi.fn() };
  const view = render(<SearchSelection {...props} />);
  const user = userEvent.setup();
  await user.click(input());
  await user.keyboard("pH{ArrowDown}");
  expect(active()).toBe(option("Alpha"));
  expect(screen.getAllByRole("option")).toHaveLength(1);
  view.rerender(<SearchSelection {...props} isDisabled={() => true} />);
  await user.keyboard("{ArrowDown}{Enter}");
  expect(active()).toBeNull();
  expect(props.onChange).not.toHaveBeenCalled();
  view.rerender(<SearchSelection {...props} getId={x => x.name} filter={(x, q) => x === beta && q === "pH"} />);
  expect(option("Beta").getAttribute("aria-selected")).toBe("true");
  expect(screen.getAllByRole("option")).toHaveLength(1);
  change("missing");
  expect(status()).toBe("검색 결과 없음");
  expect(remove("Beta")).toBeTruthy();
  await user.keyboard("{Escape}");
  expect(input().getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement).toBe(input());
});

test("IME draft and native composition keys cannot select or start intermediate requests", async () => {
  const search = vi.fn(async (_q: string) => items);
  const onChange = vi.fn();
  render(<SearchSelection {...base} search={search} onChange={onChange} />);
  const user = userEvent.setup();
  await user.click(input());
  await screen.findByRole("option", { name: "Alpha" });
  await user.keyboard("{ArrowDown}");
  fireEvent.keyDown(input(), { key: "Enter", isComposing: true });
  fireEvent.keyDown(input(), { key: "Enter", keyCode: 229 });
  fireEvent.compositionStart(input());
  change("ㅎ");
  await user.keyboard("{ArrowDown}{Enter}{Escape}");
  expect(onChange).not.toHaveBeenCalled();
  expect(search).toHaveBeenCalledTimes(1);
  change("한");
  fireEvent.compositionEnd(input());
  await screen.findByRole("option", { name: "Alpha" });
  expect(search.mock.calls.map(call => call[0])).toEqual(["", "한"]);
  expect(active()).toBeNull();
});

test("slots expose flags, text remains escaped and each instance has a separate list", async () => {
  const view = render(<>
    <SearchSelection {...base} items={items} value={[alpha]} className="host"
      renderTag={({ item }) => <b>{item.key}</b>}
      renderItem={({ item, selected, active, disabled }) => <i>{[item.key, selected, active, disabled].join("/")}</i>} />
    <SearchSelection label="코드" items={["<img src=x>"]} value={[]} onChange={() => {}} getId={x => x} getLabel={x => x} />
  </>);
  const user = userEvent.setup();
  await user.tab();
  await user.keyboard("{ArrowDown}");
  expect(input().closest(".host")).toBeTruthy();
  expect(option("Alpha").textContent).toContain("a/true/true/false");
  expect(option("Closed").textContent).toContain("c/false/false/true");
  expect(remove("Alpha").querySelector("b")?.textContent).toBe("a");
  const other = screen.getByRole("combobox", { name: "코드" });
  await user.click(other);
  expect(input().getAttribute("aria-controls")).not.toBe(other.getAttribute("aria-controls"));
  expect(option("<img src=x>").textContent).toBe("<img src=x>");
  expect(view.container.querySelector("img")).toBeNull();
});

test.each([
  [alpha, { ...alpha }], [{ ...alpha, key: "" }], [{ ...alpha, key: " " }],
  [{ name: "missing" }], [{ key: 0, name: "invalid" }], [{ key: "x", name: "" }],
])("invalid results reject the full set before filtering %#", async (...bad) => {
  const user = userEvent.setup();
  const view = render(<SearchSelection {...base} items={bad as Team[]} filter={() => false} value={[beta]} />);
  await user.click(input());
  expect(status()).toContain("검색할 수 없습니다");
  expect(screen.queryByRole("option")).toBeNull();
  expect(remove("Beta")).toBeTruthy();
  view.rerender(<SearchSelection {...base} items={items} value={[beta]} />);
  expect(status()).toBe("검색 결과 3개");
});

test.each([
  { items }, { search: undefined }, { label: " " }, { value: [alpha, beta] },
  { multiple: true, value: [alpha, alpha] }, { value: [{ key: "", name: "invalid" }] },
  { multiple: 0 }, { className: false }, { renderTag: true }, { renderItem: null },
  { getRemoveLabel: 1 }, { getRemoveLabel: () => "  ", value: [alpha] },
  { filter: "x" }, { isDisabled: false }, { getId: undefined }, { getLabel: null },
  { onChange: false }, { value: undefined }, { search: true },
])("bad configuration fails before any search %#", bad => {
  const search = vi.fn(async () => items);
  const props = { ...base, search, ...bad } as unknown as SearchSelectionProps<Team>;
  expect(() => render(<SearchSelection {...props} />)).toThrow();
  expect(search).not.toHaveBeenCalled();
});

function requests() {
  const calls: {
    query: string; signal: AbortSignal; resolve: (items: readonly Team[]) => void;
    reject: (error: Error) => void;
  }[] = [];
  const search = (query: string, signal: AbortSignal) =>
    new Promise<readonly Team[]>((resolve, reject) => calls.push({ query, signal, resolve, reject }));
  return { calls, search };
}

test("async multiple preserves tags through loading, ABA, late rejection, empty, error and recovery", async () => {
  const { search, calls } = requests();
  const user = userEvent.setup();
  const onChange = vi.fn();
  render(<SearchSelection {...base} search={search} multiple value={[beta]} onChange={onChange} />);
  await user.click(input());
  expect(calls[0].query).toBe("");
  expect(status()).toBe("검색 중");
  change("a");
  change("b");
  change("a");
  expect(calls.map(x => x.signal.aborted)).toEqual([true, true, true, false]);
  expect(remove("Beta")).toBeTruthy();
  await act(async () => calls[3].resolve(items));
  await user.keyboard("{ArrowDown}");
  await act(async () => {
    calls[0].resolve([]);
    calls[1].resolve([beta]);
    calls[2].reject(new Error("private"));
  });
  expect(active()).toBe(option("Alpha"));
  expect(option("Beta").getAttribute("aria-selected")).toBe("true");
  change("empty");
  expect(active()).toBeNull();
  expect(screen.queryByRole("option")).toBeNull();
  await act(async () => calls[4].resolve([]));
  expect(status()).toBe("검색 결과 없음");
  change("error");
  await act(async () => calls[5].reject(new Error("private")));
  expect(status()).toContain("검색할 수 없습니다");
  expect(document.body.textContent).not.toContain("private");
  expect(remove("Beta")).toBeTruthy();
  change("duplicate");
  await act(async () => calls[6].resolve([alpha, alpha]));
  expect(status()).toContain("검색할 수 없습니다");
  change("recover");
  await act(async () => calls[7].resolve([locked, alpha]));
  await user.keyboard("{ArrowDown}{Enter}");
  expect(onChange.mock.calls).toEqual([[[beta, alpha]]]);
  expect(calls[8].query).toBe("");
  await user.click(remove("Beta"));
  expect(onChange).toHaveBeenLastCalledWith([]);
});

test("search replacement cancels, filter replacement reuses the result, local switch cancels", async () => {
  const first = requests(), second = requests();
  const props = { ...base, value: [alpha], onChange: vi.fn() };
  const view = render(<SearchSelection {...props} search={first.search} />);
  const user = userEvent.setup();
  await user.click(input());
  view.rerender(<SearchSelection {...props} search={second.search} />);
  expect(first.calls[0].signal.aborted).toBe(true);
  await act(async () => second.calls[0].resolve(items));
  await act(async () => first.calls[0].reject(new Error()));
  view.rerender(<SearchSelection {...props} search={second.search} filter={x => x === beta} />);
  expect(second.calls).toHaveLength(1);
  await user.click(option("Beta"));
  expect(props.onChange.mock.calls).toEqual([[[beta]]]);
  view.rerender(<SearchSelection {...props} items={[alpha]} />);
  expect(second.calls[0].signal.aborted).toBe(true);
  await user.click(input());
  expect(option("Alpha")).toBeTruthy();
});

test.each([
  () => { throw new Error("private"); },
  async () => null, async () => [{}], () => items,
])("search failures show a recoverable state %#", async search => {
  const view = render(<SearchSelection {...base} search={search as () => Promise<Team[]>} />);
  await userEvent.setup().click(input());
  await waitFor(() => expect(status()).toContain("검색할 수 없습니다"));
  view.rerender(<SearchSelection {...base} items={items} />);
  expect(option("Alpha")).toBeTruthy();
});

test("candidate callback failure is safe even after a valid row", async () => {
  const view = render(<SearchSelection {...base} items={items} filter={x => {
    if (x === beta) throw new Error("private");
    return true;
  }} />);
  await userEvent.setup().click(input());
  expect(status()).toContain("검색할 수 없습니다");
  expect(document.body.textContent).not.toContain("private");
  view.rerender(<SearchSelection {...base} items={items} isDisabled={() => null as unknown as boolean} />);
  expect(screen.queryByRole("option")).toBeNull();
  expect(status()).toContain("검색할 수 없습니다");
});

test("StrictMode cleanup aborts all generations, late completions and saved events have no effects", async () => {
  const onChange = vi.fn();
  const { search, calls } = requests();
  let state!: SearchSelectionState<Team>;
  function Host() {
    state = useSearchSelection({ ...base, search, value: [alpha], onChange });
    return <input aria-label="팀" {...state.inputProps} />;
  }
  for (let i = 0; i < 3; i++) {
    const view = render(<StrictMode><Host /></StrictMode>);
    await userEvent.setup().click(input());
    await act(async () => calls.at(-1)!.resolve(items));
    const choose = state.getOptionProps(beta).onClick!;
    const clear = state.getRemoveProps(alpha).onClick!;
    change("pending");
    change("another");
    view.unmount();
    expect(calls.every(call => call.signal.aborted)).toBe(true);
    await act(async () => {
      calls.at(-2)!.reject(new Error("private"));
      calls.at(-1)!.resolve(items);
      choose({} as never);
      clear({} as never);
    });
    expect(onChange).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(document.body);
  }
});

test("active ID follows reordering and disappears with the option; lookup is scoped", async () => {
  const user = userEvent.setup();
  let state!: SearchSelectionState<Team>;
  function Host({ rows }: { rows: Team[] }) {
    state = useSearchSelection({ ...base, items: rows });
    return <>
      <input {...state.inputProps} aria-label="팀" />
      <ul {...state.listProps} aria-label="팀">
        {state.options.map(x => <li key={x.key} {...state.getOptionProps(x)}>{x.name}</li>)}
      </ul>
    </>;
  }
  const view = render(<Host rows={[alpha, beta]} />);
  await user.click(input());
  await user.keyboard("{ArrowDown}");
  view.rerender(<Host rows={[beta, { ...alpha }]} />);
  expect(active()).toBe(option("Alpha"));
  expect(state.activeId).toBe("a");
  view.rerender(<Host rows={[beta]} />);
  expect(active()).toBeNull();
  expect(() => state.getOptionProps(alpha)).toThrow(RangeError);
  expect(() => state.getRemoveProps(beta)).toThrow(RangeError);
  await user.tab();
  expect(screen.queryByRole("listbox")).toBeNull();
});

test("the list scrolls the active option into view without moving DOM focus", async () => {
  const user = userEvent.setup();
  render(<Picker />);
  await user.click(input());
  const list = screen.getByRole("listbox");
  Object.defineProperty(list, "clientHeight", { value: 60 });
  list.getBoundingClientRect = () => new DOMRect(0, 10, 100, 60);
  option("Beta").getBoundingClientRect = () => new DOMRect(0, 65, 100, 35);
  option("Alpha").getBoundingClientRect = () => new DOMRect(0, -20, 100, 35);
  await user.keyboard("{ArrowUp}");
  expect(list.scrollTop).toBe(30);
  await user.keyboard("{ArrowDown}");
  expect(list.scrollTop).toBe(0);
  expect(document.activeElement).toBe(input());
});

test("modified arrows keep native text editing and never move or open the list", async () => {
  render(<Picker />);
  const user = userEvent.setup();
  await user.click(input());
  await user.keyboard("{ArrowDown}");
  for (const modifier of ["shiftKey", "ctrlKey", "altKey", "metaKey"]) {
    for (const key of ["ArrowUp", "ArrowDown"]) {
      expect(fireEvent.keyDown(input(), { key, [modifier]: true })).toBe(true);
      expect(active()).toBe(option("Alpha"));
    }
  }
  await user.keyboard("{Escape}");
  expect(fireEvent.keyDown(input(), { key: "ArrowUp", shiftKey: true })).toBe(true);
  expect(screen.queryByRole("listbox")).toBeNull();
});

test("search handles Enter even when loading, empty and error states hide the popup", async () => {
  const { search, calls } = requests();
  const onChange = vi.fn();
  render(<SearchSelection {...base} search={search} onChange={onChange} />);
  const user = userEvent.setup();
  await user.click(input());
  function collapsed(message: string) {
    expect(status()).toContain(message);
    expect(input().getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(active()).toBeNull();
    expect(fireEvent.keyDown(input(), { key: "Enter" })).toBe(false);
    expect(onChange).not.toHaveBeenCalled();
  }
  collapsed("검색 중");
  await act(async () => calls[0].resolve([]));
  collapsed("검색 결과 없음");
  change("bad");
  await act(async () => calls[1].reject(new Error()));
  collapsed("검색할 수 없습니다");
  await user.keyboard("{Escape}");
  expect(status()).toBe("");
  expect(fireEvent.keyDown(input(), { key: "Enter" })).toBe(true);
  change("ok");
  await act(async () => calls[2].resolve(items));
  expect(input().getAttribute("aria-expanded")).toBe("true");
  expect(screen.getByRole("listbox").id).toBe(input().getAttribute("aria-controls"));
});

test("translated removal label follows the controlled object and keeps the focus action", async () => {
  const onChange = vi.fn();
  const props = { ...base, items, value: [alpha], onChange };
  const view = render(<SearchSelection {...props} getRemoveLabel={x => "Remove " + x.name} />);
  expect(screen.getByRole("button", { name: "Remove Alpha" })).toBeTruthy();
  view.rerender(<SearchSelection {...props} value={[{ ...alpha, name: "기획" }]}
    getRemoveLabel={x => "#" + x.name + " 삭제"} />);
  await userEvent.setup().click(screen.getByRole("button", { name: "#기획 삭제" }));
  expect(onChange.mock.calls).toEqual([[[]]]);
  expect(document.activeElement).toBe(input());
});

test("Enter in a local search cannot submit a prior selection while feedback is shown", async () => {
  const submit = vi.fn();
  const onChange = vi.fn();
  const user = userEvent.setup();
  render(
    <form onSubmit={event => { event.preventDefault(); submit(); }}>
      <SearchSelection {...base} items={items} value={[alpha]} onChange={onChange} />
      <button type="submit">제출</button>
    </form>,
  );
  await user.click(input());
  await user.keyboard("Closed{ArrowDown}{Enter}");
  expect(active()).toBeNull();
  await user.keyboard("X{Enter}");
  expect(status()).toBe("검색 결과 없음");
  expect(submit).not.toHaveBeenCalled();
  expect(onChange).not.toHaveBeenCalled();
  expect(remove("Alpha")).toBeTruthy();
  await user.keyboard("{Escape}{Enter}");
  expect(submit).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole("button", { name: "제출" }));
  expect(submit).toHaveBeenCalledTimes(2);
});
