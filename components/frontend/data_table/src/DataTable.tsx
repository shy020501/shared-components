import { Fragment, useState, type ReactNode } from "react";
import "./data-table.css";

export type DataTableValue = string | number | boolean | null | undefined;

export type DataTableColumn<T> = Readonly<{
  id: string;
  title: string;
  accessor: (row: T) => DataTableValue;
  cell?: (row: T, value: DataTableValue) => ReactNode;
  sortable?: boolean;
  filter?: true | ((row: T, query: string) => boolean);
}>;

export type DataTableProps<T> = Readonly<{
  rows: readonly T[];
  columns: readonly DataTableColumn<T>[];
  getRowId: (row: T) => string | number;
  pageSize?: number;
  caption?: string;
  loading?: boolean;
  error?: string;
  empty?: ReactNode;
  className?: string;
}>;

export type DataTableState<T> = Readonly<{
  status: "ready" | "loading" | "error";
  error: string | undefined;
  viewKey: string;
  search: string;
  setSearch: (text: string) => void;
  filters: ReadonlyMap<string, string>;
  setFilter: (id: string, text: string) => void;
  sort: Readonly<{ id: string; direction: "ascending" | "descending" }> | undefined;
  toggleSort: (id: string) => void;
  page: number;
  pageCount: number;
  setPage: (page: number) => void;
  total: number;
  visibleRows: readonly Readonly<{ key: string; row: T; values: readonly DataTableValue[] }>[];
}>;

type Query = Pick<DataTableState<unknown>, "viewKey" | "search" | "filters" | "sort" | "page">
  & { pageSize: number };

function initialQuery(viewKey: string, pageSize: number): Query {
  return { viewKey, pageSize, search: "", filters: new Map(), sort: undefined, page: 1 };
}

function compare(a: DataTableValue, b: DataTableValue): number {
  if (a == null) return b == null ? 0 : -1;
  if (b == null) return 1;
  // Keep a total order even when one column contains several primitive types.
  if (typeof a !== typeof b) return typeof a < typeof b ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

function searchKey(value: DataTableValue) {
  // Lowercase first for ẞ/ß, then unify σ/ς without merging dotless ı with i.
  return String(value ?? "").toLowerCase().replace(/[^\u0131]+/gu, part => part.toUpperCase());
}

function identify(id: string | number, seen: Set<string>) {
  const key = String(id);
  if (!key.trim() || seen.has(key) || (typeof id === "number" && !Number.isFinite(id))) {
    throw new TypeError("DataTable requires unique, non-empty IDs");
  }
  seen.add(key);
  return key;
}

export function useDataTable<T>({
  rows, columns, getRowId, pageSize = 10, loading = false, error,
}: Pick<DataTableProps<T>, "rows" | "columns" | "getRowId" | "pageSize" | "loading" | "error">): DataTableState<T> {
  if (!Number.isSafeInteger(pageSize) || pageSize < 1) {
    throw new RangeError("DataTable pageSize must be a positive safe integer");
  }
  if (!columns.length || columns.some(column => !column.title.trim())) {
    throw new TypeError("DataTable requires columns with titles");
  }
  const ids = new Set<string>();
  const schema = columns.map(column => [
    identify(column.id, ids), !!column.sortable, !!column.filter,
  ]);

  const status = error !== undefined ? "error" : loading ? "loading" : "ready";
  const viewKey = status === "ready" ? JSON.stringify(schema) : status;
  const [state, setState] = useState(() => initialQuery(viewKey, pageSize));
  const current = state.viewKey === viewKey ? state : initialQuery(viewKey, pageSize);
  const { search, filters, sort } = current;

  const rowIds = new Set<string>();
  const query = searchKey(search.trim());
  const active = columns.flatMap(({ id, filter }, index) => {
    const text = filters.get(id)?.trim();
    if (!filter || !text) return [];
    return [{ filter, index, text: filter === true ? searchKey(text) : text }];
  });
  const results = (status === "ready" ? rows : []).map(row => {
    const key = identify(getRowId(row), rowIds);
    const values = columns.map(column => {
      const value = column.accessor(row);
      if (typeof value === "number" && !Number.isFinite(value)) {
        throw new TypeError("DataTable requires finite numeric values");
      }
      return value;
    });
    return { key, row, values };
  }).filter(({ values }) => !query || values.some(value => searchKey(value).includes(query)))
    .filter(({ row, values }) => active.every(({ filter, index, text }) =>
      filter === true ? searchKey(values[index]).includes(text) : filter(row, text)
    ));

  if (sort) {
    const index = columns.findIndex(column => column.id === sort.id);
    const sign = sort.direction === "ascending" ? 1 : -1;
    results.sort((a, b) => sign * compare(a.values[index], b.values[index]));
  }
  const pageCount = Math.max(1, Math.ceil(results.length / pageSize));
  const page = current.pageSize === pageSize ? Math.min(current.page, pageCount) : 1;
  // Persist a reset or clamp before a later render can revive the old page.
  if (current !== state || current.pageSize !== pageSize || current.page !== page) {
    setState({ ...current, pageSize, page });
  }
  const start = (page - 1) * pageSize;

  // A control from a previous schema must not reintroduce a removed column.
  function update(change: (prev: Query) => Query) {
    if (status === "ready") setState(prev => prev.viewKey === viewKey ? change(prev) : prev);
  }

  function setSearch(text: string) {
    update(prev => ({ ...prev, search: text, page: 1 }));
  }

  function setFilter(id: string, text: string) {
    if (!columns.some(column => column.id === id && column.filter)) {
      throw new TypeError("DataTable requires a filterable column ID");
    }
    update(prev => {
      const next = new Map(prev.filters);
      if (text) next.set(id, text);
      else next.delete(id);
      return { ...prev, filters: next, page: 1 };
    });
  }

  function toggleSort(id: string) {
    if (!columns.some(column => column.id === id && column.sortable)) {
      throw new TypeError("DataTable requires a sortable column ID");
    }
    update(prev => {
      const next: Query["sort"] = prev.sort?.id !== id ? { id, direction: "ascending" }
        : prev.sort.direction === "ascending" ? { id, direction: "descending" } : undefined;
      return { ...prev, sort: next, page: 1 };
    });
  }

  function setPage(next: number) {
    if (!Number.isSafeInteger(next) || next < 1 || next > pageCount) {
      throw new RangeError("DataTable requires a valid page");
    }
    update(prev => ({ ...prev, page: next }));
  }

  return {
    status, error: error === undefined ? undefined : error.trim() || "데이터를 불러오지 못했습니다.",
    viewKey, search, setSearch, filters, setFilter, sort, toggleSort,
    page, pageCount, setPage, total: results.length, visibleRows: results.slice(start, start + pageSize),
  };
}

export function DataTable<T>(props: DataTableProps<T>) {
  const { columns, caption = "데이터 표", empty = "결과가 없습니다.", className } = props;
  const {
    status, error, viewKey, search, setSearch, filters, setFilter, sort, toggleSort,
    page, pageCount, setPage, total, visibleRows,
  } = useDataTable(props);

  return (
    <div className={["sc-data-table", className].filter(Boolean).join(" ")}>
      {status === "error" ? (
        <div role="alert">{error}</div>
      ) : status === "loading" ? (
        <div role="status">불러오는 중…</div>
      ) : (
        <Fragment key={viewKey}>
          <div className="sc-data-table__controls">
            <label>검색
              <input type="search" value={search} onChange={event => setSearch(event.currentTarget.value)} />
            </label>
            {columns.map(column => column.filter && (
              <label key={column.id}>{column.title} 필터
                <input value={filters.get(column.id) ?? ""}
                  onChange={event => setFilter(column.id, event.currentTarget.value)} />
              </label>
            ))}
          </div>
          <div className="sc-data-table__scroll">
            <table className="sc-data-table__grid">
              <caption>{caption}</caption>
              <thead>
                <tr>
                  {columns.map(({ id, title, sortable }) => {
                    const direction = sort?.id === id ? sort.direction : undefined;
                    return (
                      <th key={id} scope="col" aria-sort={direction}>
                        {sortable ? (
                          <button type="button" onClick={() => toggleSort(id)}>
                            {title} <span aria-hidden="true">
                              {direction === "ascending" ? "↑" : direction === "descending" ? "↓" : "↕"}
                            </span>
                          </button>
                        ) : title}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {visibleRows.map(({ key, row, values }) => (
                  <tr key={key}>
                    {columns.map(({ id, cell }, index) => (
                      <td key={id}>{cell ? cell(row, values[index]) : String(values[index] ?? "")}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="sc-data-table__footer">
            <div role="status">
              {total ? `총 ${total}건 · ${page} / ${pageCount} 페이지` : empty}
            </div>
            {total > 0 && (
              <nav aria-label={`${caption} 페이지 이동`}>
                <button type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>이전</button>
                <button type="button" disabled={page === pageCount} onClick={() => setPage(page + 1)}>다음</button>
              </nav>
            )}
          </div>
        </Fragment>
      )}
    </div>
  );
}
