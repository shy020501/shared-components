import { useLayoutEffect, useRef } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { DataTable, useDataTable, type DataTableProps } from "@shared-components/data-table";

type Book = { id: number; title: string; stock: number };

export const props: DataTableProps<Book> = {
  caption: "도서 재고",
  rows: [
    { id: 1, title: "바다", stock: 12 },
    { id: 2, title: "산", stock: 3 },
    { id: 3, title: "강", stock: 7 },
  ],
  columns: [
    { id: "title", title: "도서명", accessor: book => book.title, filter: true },
    { id: "stock", title: "재고", accessor: book => book.stock, sortable: true,
      cell: book => <strong>{book.stock}권</strong> },
  ],
  getRowId: book => book.id,
  pageSize: 2,
  className: "books",
};

// The host owns the entire view, including the controls and announcements.
export function BookCards(input: DataTableProps<Book>) {
  const table = useDataTable(input);
  const search = useRef<HTMLInputElement>(null);
  const currentPage = useRef<HTMLButtonElement>(null);
  const focusedPage = useRef<HTMLButtonElement | null>(null);

  useLayoutEffect(() => {
    // Restore only when the host removed the focused button.
    if (focusedPage.current && !focusedPage.current.isConnected) {
      focusedPage.current = null;
      (currentPage.current ?? search.current)?.focus();
    }
  });

  if (table.status === "error") return <p role="alert">{table.error}</p>;
  if (table.status === "loading") return <p role="status">도서 조회 중…</p>;

  const order = table.sort?.direction === "ascending" ? "오름차순"
    : table.sort ? "내림차순" : "입력 순서";
  return (
    <section key={table.viewKey} aria-label="도서 카드">
      <label>도서 검색
        <input ref={search} type="search" value={table.search} onChange={e => table.setSearch(e.currentTarget.value)} />
      </label>
      <div>
        <label>제목 필터
          <input value={table.filters.get("title") ?? ""}
            onChange={e => table.setFilter("title", e.currentTarget.value)} />
        </label>
        <button type="button" onClick={() => table.toggleSort("stock")}>재고 정렬</button>
      </div>
      <p role="status">
        {order} · {table.total ? `총 ${table.total}건 · ${table.page} / ${table.pageCount} 페이지` : "일치하는 도서 없음"}
      </p>
      {table.total > 0 && <>
        <nav aria-label="카드 페이지 이동">
          {Array.from({ length: table.pageCount }, (_, index) => (
            <button key={index} type="button" aria-current={index + 1 === table.page ? "page" : undefined}
              ref={index + 1 === table.page ? currentPage : undefined}
              onFocus={event => { focusedPage.current = event.currentTarget; }}
              onBlur={() => { focusedPage.current = null; }}
              onClick={() => table.setPage(index + 1)}>{index + 1}페이지</button>
          ))}
        </nav>
        <ul aria-label="도서 목록" style={{
          display: "grid", gap: "1rem", padding: 0, listStyle: "none",
          gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 14rem), 1fr))",
        }}>
          {table.visibleRows.map(({ key, row }) => (
            <li key={key} style={{ border: "1px solid", padding: "1rem", overflowWrap: "anywhere" }}>
              <h3>{row.title}</h3>
              재고 {row.stock}권
            </li>
          ))}
        </ul>
      </>}
    </section>
  );
}

export async function verify() {
  const host = document.getElementById("root")!;
  const root = createRoot(host);
  const show = (state: Partial<DataTableProps<Book>>) =>
    flushSync(() => root.render(<DataTable {...props} {...state} />));
  const status = () => host.querySelector('[role="status"]')?.textContent;
  const titles = () => Array.from(host.querySelectorAll("td"), cell => cell.textContent)
    .filter(value => props.rows.some(book => book.title === value)).join(",");

  const cards = (state: Partial<DataTableProps<Book>>) =>
    flushSync(() => root.render(<BookCards {...props} {...state} />));
  cards({ loading: true });
  if (status() !== "도서 조회 중…") throw Error("card loading");
  cards({ error: "조회 실패", loading: true });
  if (host.querySelector('[role="alert"]')?.textContent !== "조회 실패") throw Error("card error");
  cards({ rows: [] });
  if (!status()?.includes("일치하는 도서 없음") || host.querySelector("nav")) throw Error("empty cards");
  cards({});
  const button = (name: string) => Array.from(host.querySelectorAll("button"))
    .find(element => element.textContent?.trim() === name)!;
  flushSync(() => button("재고 정렬").click());
  const books = () => Array.from(host.querySelectorAll("h3"), title => title.textContent).join(",");
  if (books() !== "산,강" || !status()?.includes("오름차순")) throw Error("card sort");
  flushSync(() => button("2페이지").click());
  if (books() !== "바다" || button("2페이지").getAttribute("aria-current") !== "page") throw Error("card page");
  button("2페이지").focus();
  cards({ rows: props.rows.slice(0, 2) });
  if (document.activeElement !== button("1페이지")) throw Error("card page focus");
  if (books() !== "산,바다" || !status()?.includes("1 / 1")) throw Error("card shrink");

  show({ loading: true });
  if (status() !== "불러오는 중…" || host.querySelector("table")) throw Error("loading");
  show({ error: "조회 실패" });
  if (host.querySelector('[role="alert"]')?.textContent !== "조회 실패" || status()) {
    throw Error("error");
  }
  show({ rows: [] });
  if (status() !== "결과가 없습니다." || host.querySelector("nav")) throw Error("empty");
  show({});
  const table = host.querySelector("table")!;
  const header = Array.from(table.querySelectorAll("button")).find(el => el.textContent?.startsWith("재고"))!;
  if (!table.offsetWidth || getComputedStyle(host.querySelector(".books")!).display !== "grid"
      || titles() !== "바다,산") throw Error("initial render");
  header.focus();
  flushSync(() => header.click());
  if (document.activeElement !== header || titles() !== "산,강"
      || table.querySelector("th[aria-sort]")?.getAttribute("aria-sort") !== "ascending") throw Error("sort");
  const previous = button("이전");
  const next = button("다음");
  flushSync(() => next.click());
  if (titles() !== "바다" || table.querySelector("strong")?.textContent !== "12권"
      || status() !== "총 3건 · 2 / 2 페이지" || !next.disabled || previous.disabled) {
    throw Error("last page");
  }
  flushSync(() => previous.click());
  if (titles() !== "산,강" || !previous.disabled || next.disabled) throw Error("first page");
}
