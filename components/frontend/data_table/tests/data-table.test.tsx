import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  DataTable, type DataTableColumn, type DataTableProps, type DataTableValue,
} from "@shared-components/data-table";

afterEach(cleanup);

type Item = Readonly<{ name: string; team: string; count: number }>;
const rows: readonly Item[] = Object.freeze([
  { name: "Ax", team: "Blue", count: 10 },
  { name: "Bx", team: "Red", count: 1 },
  { name: "Cx", team: "Blue", count: 2 },
  { name: "D", team: "Blue", count: 0 },
  { name: "Ex", team: "Blue", count: 2 },
  { name: "Fx", team: "Blue", count: 4 },
].map(row => Object.freeze(row)));
const columns: readonly DataTableColumn<Item>[] = Object.freeze([
  { id: "name", title: "이름", accessor: row => row.name, sortable: true },
  { id: "team", title: "팀", accessor: row => row.team, filter: true },
  { id: "count", title: "수량", accessor: row => row.count, sortable: true,
    cell: (row, value) => <strong title={row.name}>{value}개</strong> },
] satisfies DataTableColumn<Item>[]);
const props: DataTableProps<Item> = Object.freeze({
  rows, columns, pageSize: 2, getRowId: (row: Item) => row.name,
});

const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const status = () => screen.getByRole("status").textContent;
const names = () => screen.getAllByRole("row").slice(1).map(row =>
  within(row).getAllByRole("cell")[0].textContent
);

test("search precedes column predicates, then stable numeric sort and pagination", async () => {
  const user = userEvent.setup();
  const filter = vi.fn((row: Item, text: string) => row.name.endsWith(text));
  render(<DataTable {...props} columns={[{ ...columns[0], filter }, ...columns.slice(1)]} />);
  expect(names()).toEqual(["Ax", "Bx"]);
  await user.click(button("다음"));
  expect(names()).toEqual(["Cx", "D"]);
  await user.type(screen.getByRole("searchbox"), " X ");
  expect(names()).toEqual(["Ax", "Bx"]);
  expect(status()).toBe("총 5건 · 1 / 3 페이지");
  await user.click(button("다음"));
  await user.type(screen.getByLabelText("팀 필터"), "LU");
  expect(names()).toEqual(["Ax", "Cx"]);
  expect(status()).toBe("총 4건 · 1 / 2 페이지");
  await user.type(screen.getByLabelText("이름 필터"), "x");
  expect(filter.mock.calls.map(([row]) => row.name)).toEqual(["Ax", "Bx", "Cx", "Ex", "Fx"]);
  await user.click(button("다음"));
  await user.click(button("수량"));
  expect(names()).toEqual(["Cx", "Ex"]);
  expect(screen.getByTitle("Cx").textContent).toBe("2개");
  await user.click(button("다음"));
  expect(names()).toEqual(["Fx", "Ax"]);
  expect(button("다음").disabled).toBe(true);
  await user.click(button("수량"));
  expect(names()).toEqual(["Ax", "Fx"]);
  await user.click(button("다음"));
  expect(names()).toEqual(["Cx", "Ex"]);
  await user.click(button("수량"));
  expect(names()).toEqual(["Ax", "Cx"]);
  expect(rows.map(row => row.name)).toEqual(["Ax", "Bx", "Cx", "D", "Ex", "Fx"]);
});

test("keyboard cycles the active header only and never submits a host form", async () => {
  const user = userEvent.setup();
  const submit = vi.fn(event => event.preventDefault());
  render(<form onSubmit={submit}><DataTable {...props} caption="재고" /></form>);
  const table = screen.getByRole("table", { name: "재고" });
  expect(table.querySelector("[aria-sort]")).toBeNull();
  expect(screen.queryByRole("button", { name: "팀" })).toBeNull();
  await user.tab();
  await user.tab();
  await user.tab();
  expect(document.activeElement).toBe(button("이름"));
  await user.keyboard("{Enter}");
  expect(button("이름").closest("th")?.getAttribute("aria-sort")).toBe("ascending");
  await user.tab();
  await user.keyboard(" ");
  expect(names()).toEqual(["D", "Bx"]);
  expect(table.querySelectorAll("[aria-sort]")).toHaveLength(1);
  const header = button("수량").closest("th")!;
  expect(header.getAttribute("scope")).toBe("col");
  expect(header.getAttribute("aria-sort")).toBe("ascending");
  await user.keyboard("{Enter}");
  expect(header.getAttribute("aria-sort")).toBe("descending");
  await user.keyboard(" ");
  expect(table.querySelector("[aria-sort]")).toBeNull();
  expect(names()).toEqual(["Ax", "Bx"]);
  await user.click(button("다음"));
  expect(submit).not.toHaveBeenCalled();
});

test("clamps after shrink, retains corrected position on growth and resets for size", async () => {
  const user = userEvent.setup();
  const { rerender } = render(<DataTable {...props} />);
  expect(button("이전").disabled).toBe(true);
  await user.click(button("다음"));
  await user.click(button("다음"));
  rerender(<DataTable {...props} rows={rows.slice(0, 3)} />);
  expect(status()).toBe("총 3건 · 2 / 2 페이지");
  expect(names()).toEqual(["Cx"]);
  expect(button("다음").disabled).toBe(true);
  rerender(<DataTable {...props} />);
  expect(names()).toEqual(["Cx", "D"]);
  await user.click(button("이전"));
  expect(names()).toEqual(["Ax", "Bx"]);
  await user.click(button("다음"));
  rerender(<DataTable {...props} pageSize={1} />);
  expect(names()).toEqual(["Ax"]);
  await user.click(button("다음"));
  rerender(<DataTable {...props} rows={[]} />);
  expect(status()).toBe("결과가 없습니다.");
  expect(screen.queryByRole("navigation")).toBeNull();
  rerender(<DataTable {...props} />);
  expect(names()).toEqual(["Ax", "Bx"]);
});

test("loading, error, custom empty slot and recovery keep stale data hidden", async () => {
  const user = userEvent.setup();
  const getRowId = vi.fn(props.getRowId);
  const { rerender } = render(<DataTable {...props} getRowId={getRowId} loading />);
  expect(status()).toBe("불러오는 중…");
  expect(screen.queryByRole("table")).toBeNull();
  rerender(<DataTable {...props} getRowId={getRowId} loading error="<b>실패</b>" />);
  const alert = screen.getByRole("alert");
  expect(alert.textContent).toBe("<b>실패</b>");
  expect(alert.childElementCount).toBe(0);
  expect(getRowId).not.toHaveBeenCalled();
  rerender(<DataTable {...props} error=" " />);
  expect(screen.getByRole("alert").textContent).toBe("데이터를 불러오지 못했습니다.");
  rerender(<DataTable {...props} empty={<em>찾을 수 없음</em>} />);
  await user.type(screen.getByRole("searchbox"), "zzz");
  expect(status()).toBe("찾을 수 없음");
  expect(names()).toEqual([]);
  await user.clear(screen.getByRole("searchbox"));
  expect(names()).toEqual(["Ax", "Bx"]);
  await user.click(button("다음"));
  rerender(<DataTable {...props} loading />);
  rerender(<DataTable {...props} />);
  expect(names()).toEqual(["Ax", "Bx"]);
});

test("another row type, default page size, safe text and stable row keys", async () => {
  const user = userEvent.setup();
  const values = Array.from({ length: 11 }, (_, i) => i);
  const column: DataTableColumn<number> = {
    id: "__proto__", title: "번호", accessor: n => n, sortable: true,
    cell: n => <input aria-label={String(n)} />,
  };
  const { rerender, unmount } = render(
    <DataTable rows={values} getRowId={n => n} columns={[column]} className="inventory" />
  );
  expect(screen.getAllByRole("cell")).toHaveLength(10);
  expect(screen.getByRole("table").closest(".inventory")).toBeTruthy();
  const field = screen.getByLabelText("3");
  await user.type(field, "edit");
  await user.click(button("번호"));
  await user.click(button("번호"));
  expect(screen.getByLabelText("3")).toBe(field);
  expect((field as HTMLInputElement).value).toBe("edit");
  rerender(<DataTable rows={values} getRowId={n => n} columns={[
    { id: "raw", title: "문자", accessor: n => `<img src=x>${n}` },
  ]} />);
  expect(names()[0]).toBe("<img src=x>0");
  expect(screen.queryByRole("img")).toBeNull();
  expect(screen.queryByRole("button", { name: "번호" })).toBeNull();
  unmount();
  expect(screen.queryByRole("table")).toBeNull();
});

test("orders nullish, booleans, numbers and strings consistently", async () => {
  const user = userEvent.setup();
  const values: readonly DataTableValue[] = ["10", true, 4, null, false, "2", undefined];
  render(<DataTable rows={values} getRowId={value => String(value)}
    columns={[{ id: "value", title: "값", accessor: value => value, sortable: true }]} />);
  await user.click(button("값"));
  expect(names()).toEqual(["", "", "false", "true", "4", "10", "2"]);
  await user.type(screen.getByRole("searchbox"), "FALSE");
  expect(names()).toEqual(["false"]);
});

test.each([0, -1, 1.2, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])(
  "rejects invalid page size %s", pageSize => {
    expect(() => render(<DataTable {...props} pageSize={pageSize} />)).toThrow(RangeError);
  },
);

test("rejects invalid schema, duplicate keys beyond page one and non-finite data", () => {
  const invalid: Partial<DataTableProps<Item>>[] = [
    { columns: [] }, { columns: [columns[0], columns[0]] },
    { columns: [{ ...columns[0], title: " " }] }, { columns: [{ ...columns[0], id: "" }] },
    { getRowId: () => " " }, { getRowId: () => NaN },
    { getRowId: row => row.name === "Fx" ? 1 : row.name === "Ex" ? "1" : row.name },
    { columns: [{ ...columns[0], accessor: () => Infinity }] },
  ];
  for (const patch of invalid) {
    expect(() => render(<DataTable {...props} {...patch} />)).toThrow(TypeError);
  }
});

test("propagates callback failures to the host", () => {
  const fail = () => { throw new Error("host failure"); };
  expect(() => render(<DataTable {...props} getRowId={fail} />)).toThrow("host failure");
});

test("combines active filters and clears obsolete conditions when the schema changes", async () => {
  const user = userEvent.setup();
  const filtered = [
    ...columns.slice(0, 2),
    { ...columns[2], filter: (row: Item, min: string) => row.count >= Number(min) },
  ];
  const { rerender } = render(<DataTable {...props} columns={filtered} />);
  await user.type(screen.getByLabelText("팀 필터"), "blue");
  await user.type(screen.getByLabelText("수량 필터"), " 3 ");
  await user.click(button("수량"));
  expect(names()).toEqual(["Fx", "Ax"]);
  await user.type(screen.getByRole("searchbox"), "개");
  expect(names()).toEqual([]);
  rerender(<DataTable {...props} columns={[...filtered]} />);
  expect(status()).toBe("결과가 없습니다.");
  rerender(<DataTable {...props} />);
  expect(names()).toEqual(["Ax", "Bx"]);
  expect(screen.getByRole<HTMLInputElement>("searchbox").value).toBe("");
  expect(screen.getByLabelText<HTMLInputElement>("팀 필터").value).toBe("");
  expect(screen.getByRole("table").querySelector("[aria-sort]")).toBeNull();
});

test.each(["search", "filter"])("%s matches Unicode case variants as literal text", async mode => {
  const user = userEvent.setup();
  const values = ["ΟΣ", "ος", "οσ", "Straße", "ẞ", "I", "ı", ".*", "바다"];
  render(<DataTable rows={values} getRowId={value => value}
    columns={[{ id: "word", title: "단어", accessor: value => value, filter: true }]} />);
  const input = mode === "search" ? screen.getByRole("searchbox") : screen.getByLabelText("단어 필터");
  for (const sigma of ["Σ", "σ", "ς"]) {
    await user.type(input, sigma);
    expect(names()).toEqual(["ΟΣ", "ος", "οσ"]);
    await user.clear(input);
  }
  await user.type(input, "ss");
  expect(names()).toEqual(["Straße", "ẞ"]);
  await user.clear(input);
  await user.type(input, "i");
  expect(names()).toEqual(["I"]);
  await user.clear(input);
  await user.type(input, ".*");
  expect(names()).toEqual([".*"]);
});
