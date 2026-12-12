import { useState, type ReactNode } from "react";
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

type Sort = { index: number; direction: "ascending" | "descending" };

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

export function DataTable<T>(props: DataTableProps<T>) {
  const { columns, pageSize = 10, loading = false, error, className } = props;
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

  return (
    <div className={["sc-data-table", className].filter(Boolean).join(" ")}>
      {error !== undefined ? (
        <div role="alert">{error.trim() || "데이터를 불러오지 못했습니다."}</div>
      ) : loading ? (
        <div role="status">불러오는 중…</div>
      ) : (
        <TableView key={JSON.stringify(schema)} {...props} pageSize={pageSize} />
      )}
    </div>
  );
}

function TableView<T>({
  rows, columns, getRowId, pageSize, caption = "데이터 표", empty = "결과가 없습니다.",
}: DataTableProps<T> & { pageSize: number }) {
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState<string[]>([]);
  const [sort, setSort] = useState<Sort>();
  const [page, setPage] = useState(1);
  const [previousSize, setPreviousSize] = useState(pageSize);

  const ids = new Set<string>();
  const query = searchKey(search.trim());
  const active = columns.flatMap(({ filter }, index) => {
    const text = filters[index]?.trim();
    if (!filter || !text) return [];
    return [{ filter, index, text: filter === true ? searchKey(text) : text }];
  });
  const results = rows.map(row => {
    const key = identify(getRowId(row), ids);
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
    const sign = sort.direction === "ascending" ? 1 : -1;
    results.sort((a, b) => sign * compare(a.values[sort.index], b.values[sort.index]));
  }
  const last = Math.max(1, Math.ceil(results.length / pageSize));
  const current = previousSize === pageSize ? Math.min(page, last) : 1;
  // Commit the correction so a later expansion cannot revive an invalid page.
  if (previousSize !== pageSize) setPreviousSize(pageSize);
  if (page !== current) setPage(current);
  const start = (current - 1) * pageSize;
  const visible = results.slice(start, start + pageSize);

  function toggleSort(index: number) {
    if (sort?.index !== index) setSort({ index, direction: "ascending" });
    else if (sort.direction === "ascending") setSort({ index, direction: "descending" });
    else setSort(undefined);
    setPage(1);
  }

  return (
    <>
      <div className="sc-data-table__controls">
        <label>검색
          <input type="search" value={search} onChange={event => {
            setSearch(event.currentTarget.value);
            setPage(1);
          }} />
        </label>
        {columns.map((column, index) => column.filter && (
          <label key={column.id}>{column.title} 필터
            <input value={filters[index] ?? ""} onChange={event => {
              const next = filters.slice();
              next[index] = event.currentTarget.value;
              setFilters(next);
              setPage(1);
            }} />
          </label>
        ))}
      </div>
      <div className="sc-data-table__scroll">
        <table className="sc-data-table__grid">
          <caption>{caption}</caption>
          <thead>
            <tr>
              {columns.map(({ id, title, sortable }, index) => {
                const direction = sort?.index === index ? sort.direction : undefined;
                return (
                  <th key={id} scope="col" aria-sort={direction}>
                    {sortable ? (
                      <button type="button" onClick={() => toggleSort(index)}>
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
            {visible.map(({ key, row, values }) => (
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
          {results.length ? `총 ${results.length}건 · ${current} / ${last} 페이지` : empty}
        </div>
        {results.length > 0 && (
          <nav aria-label={`${caption} 페이지 이동`}>
            <button type="button" disabled={current === 1} onClick={() => setPage(current - 1)}>이전</button>
            <button type="button" disabled={current === last} onClick={() => setPage(current + 1)}>다음</button>
          </nav>
        )}
      </div>
    </>
  );
}
