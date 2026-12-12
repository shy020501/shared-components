import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { DataTable, type DataTableProps } from "@shared-components/data-table";

type Book = { id: number; title: string; stock: number };

const props: DataTableProps<Book> = {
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

export async function verify() {
  const host = document.getElementById("root")!;
  const root = createRoot(host);
  const show = (state: Partial<DataTableProps<Book>>) =>
    flushSync(() => root.render(<DataTable {...props} {...state} />));
  const status = () => host.querySelector('[role="status"]')?.textContent;
  const titles = () => Array.from(host.querySelectorAll("tbody tr"), row =>
    row.firstElementChild?.textContent
  ).join(",");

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
  const header = table.querySelector<HTMLButtonElement>("th button")!;
  if (!table.offsetWidth || getComputedStyle(host.querySelector(".books")!).display !== "grid"
      || titles() !== "바다,산") throw Error("initial render");
  header.focus();
  flushSync(() => header.click());
  if (document.activeElement !== header || titles() !== "산,강"
      || header.closest("th")?.getAttribute("aria-sort") !== "ascending") throw Error("sort");
  const [previous, next] = host.querySelectorAll<HTMLButtonElement>("nav button");
  flushSync(() => next.click());
  if (titles() !== "바다" || table.querySelector("strong")?.textContent !== "12권"
      || status() !== "총 3건 · 2 / 2 페이지" || !next.disabled || previous.disabled) {
    throw Error("last page");
  }
  flushSync(() => previous.click());
  if (titles() !== "산,강" || !previous.disabled || next.disabled) throw Error("first page");
}
