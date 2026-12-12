import { afterEach, expect, test, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import {
  useDataTable, type DataTableProps, type DataTableState,
} from "@shared-components/data-table";

afterEach(cleanup);

const inputs: DataTableProps<number> = {
  rows: [3, 12, 11, 13, 2],
  getRowId: n => n,
  columns: [
    { id: "__proto__", title: "번호", accessor: n => n, sortable: true, filter: true },
    { id: "min", title: "최소", accessor: () => null, filter: (n, query) => n >= Number(query) },
  ],
  pageSize: 1,
};

test("infers row types, returns raw values and leaves cells to the host", () => {
  const cell = vi.fn(() => "표시");
  const { result } = renderHook(() => useDataTable({
    rows: Array.from({ length: 11 }, (_, id) => ({ id })),
    getRowId: row => row.id,
    columns: [{ id: "stock", title: "재고", accessor: row => row.id * 2, cell }],
  }));
  const table: DataTableState<{ id: number }> = result.current;
  expect(table.visibleRows).toHaveLength(10);
  expect(table.visibleRows[1]).toEqual({ key: "1", row: { id: 1 }, values: [2] });
  // @ts-expect-error The inferred row is not a string or any.
  const invalid: string = result.current.visibleRows[0].row;
  expect(invalid).toEqual({ id: 0 });
  expect(cell).not.toHaveBeenCalled();
});

test("batches search, multiple filters and sort, corrects pages and resets on schema changes", () => {
  const { result, rerender } = renderHook((props: DataTableProps<number>) => useDataTable(props),
    { initialProps: inputs });
  const table = () => result.current;
  const keys = () => table().visibleRows.map(item => item.key);
  act(() => table().setPage(4));
  act(() => {
    table().setSearch(" 1 ");
    table().setFilter("__proto__", "1");
    table().setFilter("min", " 12 ");
    table().toggleSort("__proto__");
    table().toggleSort("__proto__");
  });
  expect(table()).toMatchObject({ page: 1, pageCount: 2, total: 2, search: " 1 ",
    sort: { id: "__proto__", direction: "descending" } });
  expect(keys()).toEqual(["13"]);
  act(() => table().setPage(2));
  expect(keys()).toEqual(["12"]);
  const key = table().viewKey;
  rerender({ ...inputs, rows: [13], columns: [...inputs.columns] });
  expect(table().page).toBe(1);
  rerender(inputs);
  expect(keys()).toEqual(["13"]);
  act(() => table().setPage(2));
  rerender({ ...inputs, pageSize: 2 });
  expect(table().viewKey).toBe(key);
  expect(keys()).toEqual(["13", "12"]);
  act(() => table().setFilter("min", ""));
  expect(table().filters.has("min")).toBe(false);
  expect(keys()).toEqual(["13", "12"]);
  expect(table().total).toBe(3);
  const previous = table();
  rerender({ ...inputs, columns: [...inputs.columns].reverse() });
  act(() => previous.setFilter("min", "100"));
  expect(table().viewKey).not.toBe(key);
  expect(table()).toMatchObject({ page: 1, total: 5, sort: undefined, search: "" });
  expect(table().filters.size).toBe(0);
});

test("error precedes loading, skips callbacks, and recovery starts from defaults", () => {
  const { result, rerender } = renderHook((props: DataTableProps<number>) => useDataTable(props),
    { initialProps: inputs });
  act(() => result.current.setSearch("missing"));
  expect(result.current).toMatchObject({ status: "ready", total: 0, page: 1, pageCount: 1 });
  const getRowId = vi.fn(inputs.getRowId);
  rerender({ ...inputs, loading: true, error: " ", getRowId });
  expect(result.current).toMatchObject({ status: "error", error: "데이터를 불러오지 못했습니다.", visibleRows: [] });
  rerender({ ...inputs, loading: true, getRowId });
  act(() => result.current.setSearch("missing"));
  expect(result.current).toMatchObject({ status: "loading", search: "", total: 0 });
  expect(getRowId).not.toHaveBeenCalled();
  rerender(inputs);
  expect(result.current).toMatchObject({ status: "ready", total: 5, page: 1, search: "" });
});

test("rejects invalid controls and validates inputs even outside the current page", () => {
  const { result } = renderHook(() => useDataTable(inputs));
  for (const page of [0, -1, 1.1, 6, NaN, Infinity]) {
    expect(() => result.current.setPage(page)).toThrow(RangeError);
  }
  expect(() => result.current.toggleSort("min")).toThrow(TypeError);
  expect(() => result.current.toggleSort("missing")).toThrow(TypeError);
  expect(() => result.current.setFilter("constructor", "x")).toThrow(TypeError);
  expect(() => renderHook(() => useDataTable({ ...inputs, rows: [1, 2, 2] }))).toThrow(TypeError);
  expect(() => renderHook(() => useDataTable({ ...inputs, columns: [], loading: true }))).toThrow(TypeError);
  expect(() => renderHook(() => useDataTable({ ...inputs, pageSize: 0, error: "" }))).toThrow(RangeError);
});
