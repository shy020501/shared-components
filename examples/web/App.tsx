import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AppLayout } from "@shared-components/app-layout";
import { DataTable, useDataTable } from "@shared-components/data-table";
import { Alert, ConfirmDialog, Loading, ToastProvider, useToast } from "@shared-components/feedback";
import { Form, type FormFields } from "@shared-components/form-system";
import "./style.css";

type Book = { id: number; title: string };
type Shelf = { email: string; books: Book[]; csrf: string };
type Credentials = { email: string; password: string };

class Failure extends Error {
  constructor(readonly status: number) { super(); }
}

async function request<T>(path: string, csrf?: string, body?: object): Promise<T> {
  const response = await fetch(path, {
    credentials: "same-origin", mode: "same-origin", redirect: "error", cache: "no-store",
    ...(csrf === undefined ? {} : {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
      body: JSON.stringify(body),
    }),
  });
  if (!response.ok) throw new Failure(response.status);
  return response.status === 204 ? (undefined as T) : response.json();
}

async function token() {
  return (await request<{ csrf_token: string }>("/auth/csrf")).csrf_token;
}

async function loadShelf(): Promise<Shelf> {
  const csrf = await token();
  return { ...await request<Omit<Shelf, "csrf">>("/api/books"), csrf };
}

const unavailable = "요청을 완료하지 못했습니다. 잠시 후 다시 시도해 주세요.";

function SignIn({ open, uncertain }: { open: () => void; uncertain: () => void }) {
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState("");
  const [accepted, setAccepted] = useState(false);
  const action = joining ? "회원가입" : "로그인";

  async function submit(values: Credentials) {
    setError("");
    setAccepted(false);
    try {
      if (joining) {
        await request("/auth/register", await token(), values);
        setJoining(false);
        setAccepted(true);
      } else {
        await request("/auth/login", await token(), values);
        open();
      }
    } catch (e) {
      const status = e instanceof Failure && e.status;
      if (!joining && (!status || status === 403 || status >= 500)) return uncertain();
      setError(status === 401 ? "이메일과 비밀번호를 확인하세요." :
        status === 422 ? "올바른 이메일과 8자 이상의 비밀번호를 입력하세요." :
        status === 429 ? "시도 횟수를 초과했습니다. 나중에 다시 시도하세요." : unavailable);
    }
  }

  return <section className="signin">
    <h2>{action}</h2>
    {accepted && <Alert tone="success">가입 요청을 접수했습니다. 로그인해 주세요.</Alert>}
    {error && <Alert tone="error">{error}</Alert>}
    <Form key={action} defaultValues={{ email: "", password: "" }} onSubmit={submit}>
      {({ register }) => <>
        <label>이메일<input type="email" autoComplete="username"
          {...register("email", { required: "이메일을 입력하세요." })} /></label>
        <label>비밀번호<input type="password" autoComplete={joining ? "new-password" : "current-password"}
          {...register("password", { required: "비밀번호를 입력하세요." })} /></label>
        <button type="submit">{action}</button>
        <button type="button" className="quiet" onClick={() => {
          setError(""); setAccepted(false); setJoining(!joining);
        }}>{joining ? "로그인으로 돌아가기" : "회원가입"}</button>
      </>}
    </Form>
  </section>;
}

// Match NewBook's Unicode White_Space rule. JS trim differs for U+0085 and U+FEFF.
function bookTitle(value: string) {
  const space = /\p{White_Space}/u;
  let start = 0;
  let end = value.length;
  while (start < end && space.test(value[start])) start++;
  while (end > start && space.test(value[end - 1])) end--;
  return value.slice(start, end);
}

function BookFields({ fields, saved, busy, cards }: {
  cards: boolean;
  fields: FormFields<{ title: string }>;
  saved?: Book;
  busy: boolean;
}) {
  const label = useRef<HTMLLabelElement>(null);
  const cleared = useRef<Book | undefined>(undefined);
  useLayoutEffect(() => {
    if (busy || fields.isSubmitting || !saved || saved === cleared.current) return;
    cleared.current = saved;
    fields.reset();
    label.current?.control?.focus();
  }, [busy, fields, saved]);
  return <div className={cards ? "entry tools" : "entry"}>
    <label ref={label}>책 제목<input id="new-book" disabled={busy}
      {...fields.register("title", { validate: value => {
        const title = bookTitle(value);
        if (!title) return "책 제목을 입력하세요.";
        return Array.from(title).length <= 100 || "책 제목은 100자까지 입력하세요.";
      } })}
      {...fields.describe("title", cards ? "title-help" : undefined)} /></label>
    <button type="submit" disabled={busy}>목록에 추가</button>
    {cards && <small id="title-help">양끝 공백을 제외하고 100자까지 입력하세요.</small>}
  </div>;
}

const listing = {
  getRowId: (book: Book) => book.id,
  columns: [{
    id: "title", title: "제목", accessor: (book: Book) => book.title, sortable: true, filter: true,
  }],
  pageSize: 8,
} as const;

function Cards({ books }: { books: Book[] }) {
  const table = useDataTable({ ...listing, rows: books });
  const { page, pageCount, total, sort } = table;
  const previous = useRef<HTMLButtonElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const focusAfterMove = useRef<HTMLButtonElement | null>(null);
  function move(target: number) {
    // At a boundary the pressed button becomes disabled. Its counterpart
    // may still be disabled until React commits the new page.
    if (target === 1) focusAfterMove.current = next.current;
    if (target === pageCount) focusAfterMove.current = previous.current;
    table.setPage(target);
  }
  useLayoutEffect(() => {
    focusAfterMove.current?.focus();
    focusAfterMove.current = null;
  }, [page]);

  const order = !sort ? "등록 최신순" : sort.direction === "ascending" ? "제목 오름차순" : "제목 내림차순";
  return <section aria-label="책장">
    <div className="tools">
      <label>검색<input type="search" value={table.search}
        onChange={event => table.setSearch(event.currentTarget.value)} /></label>
      <label>제목 필터<input value={table.filters.get("title") ?? ""}
        onChange={event => table.setFilter("title", event.currentTarget.value)} /></label>
      <button onClick={() => table.toggleSort("title")}>제목 정렬</button>
    </div>
    <p role="status">
      {total ? `총 ${total}건 · ${page} / ${pageCount} 페이지` : "결과가 없습니다."} · {order}
    </p>
    {total > 0 && <>
      <ul aria-label="읽을 책" className="covers">
        {table.visibleRows.map(({ key, row }) => <li key={key}>{row.title}</li>)}
      </ul>
      <nav aria-label="읽을 책 페이지 이동" className="paging">
        <button ref={previous} disabled={page === 1} onClick={() => move(page - 1)}>이전</button>
        <button ref={next} disabled={page === pageCount} onClick={() => move(page + 1)}>다음</button>
      </nav>
    </>}
  </section>;
}

const added = "목록에 추가했습니다.";

function Library({ initial, logout, denied }: {
  initial: Shelf;
  logout: () => void;
  denied: () => void;
}) {
  const [cards, setCards] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const toast = useToast();
  const [books, setBooks] = useState(initial.books);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<Book>();
  const [notice, setNotice] = useState<"added" | "confirmed">();
  const [pending, setPending] = useState("");

  // Render the result for the view active when the write completes.
  useEffect(() => {
    if (cards && notice === "added") return toast.push({ message: added, tone: "success" });
  }, [cards, notice, toast]);

  // A lost response says nothing about the commit. Read by owner and title
  // without replaying a write or clearing a draft edited since the attempt.
  async function confirmTitle(title: string, duplicate = false) {
    setBusy(true);
    try {
      const shelf = await request<Omit<Shelf, "csrf">>("/api/books");
      if (shelf.email !== initial.email) return denied();
      setBooks(shelf.books);
      if (shelf.books.some(book => book.title === title)) {
        setPending("");
        setError(duplicate ? "이미 목록에 있는 책입니다." : "");
        setNotice(duplicate ? undefined : "confirmed");
      } else {
        setPending(title);
        setError("방금 제출한 제목이 아직 목록에 없습니다.");
      }
    } catch (e) {
      if (e instanceof Failure && [401, 403].includes(e.status)) return denied();
      setPending(title);
      setError("저장 여부를 확인하지 못했습니다.");
    } finally { setBusy(false); }
  }
  async function add(values: { title: string }) {
    if (busy) return;
    const title = bookTitle(values.title);
    setBusy(true);
    setError("");
    setNotice(undefined);
    setPending("");
    try {
      const book = await request<Book>("/api/books", initial.csrf, { title });
      setBooks([book, ...books]);
      setSaved(book);
      setNotice("added");
    } catch (e) {
      if (e instanceof Failure && [401, 403].includes(e.status)) return denied();
      if (!(e instanceof Failure) || e.status >= 500 || e.status === 409) {
        await confirmTitle(title, e instanceof Failure && e.status === 409);
      } else setError(unavailable);
    } finally { setBusy(false); }
  }
  return <AppLayout className={cards ? "reader gallery" : "reader"}
    header={<div className="masthead">
      <h1>책갈피</h1>
      <button className="quiet" aria-pressed={cards} onClick={() => {
        if (notice === "added") setNotice(undefined);
        setCards(!cards);
      }}>카드 보기</button>
    </div>}
    panelPlacement={cards ? "top" : "side"} breakpointPx={680}
    navigation={cards ? [
      { id: "add", href: "#new-book", label: "새 책 등록" },
      { id: "find", href: "#collection", label: "책장 탐색" },
    ] : []}
    renderNavigationItem={item => <strong>{item.label}</strong>}>
    <div className="account">{initial.email}
      <button className="quiet" disabled={busy}
        onClick={() => cards ? setConfirming(true) : logout()}>로그아웃</button>
    </div>
    <ConfirmDialog open={confirming} title="로그아웃할까요?"
      onCancel={() => setConfirming(false)} onConfirm={logout} confirmLabel="로그아웃 확인"
      renderContent={({ title, body, cancelButton, confirmButton }) => <>
        <div className="masthead">{title}{cancelButton}</div>
        {body}
        {confirmButton}
      </>}>
      <p>저장하지 않은 제목은 사라집니다.</p>
    </ConfirmDialog>
    <h2>나의 독서 목록</h2>
    {error && <Alert tone="error">{error}</Alert>}
    {notice === "added" && !cards && <Alert tone="success">{added}</Alert>}
    {notice === "confirmed" && <Alert tone="success">목록에 같은 제목이 있음을 확인했습니다.</Alert>}
    {pending && <button disabled={busy} onClick={() => confirmTitle(pending)}>저장 결과 확인</button>}
    <Form defaultValues={{ title: "" }} onSubmit={add}>
      {fields => <BookFields fields={fields} saved={saved} busy={busy} cards={cards} />}
    </Form>
    <div id="collection" tabIndex={-1}>
      {cards ? <Cards books={books} /> : <DataTable {...listing} rows={books} caption="읽을 책" />}
    </div>
  </AppLayout>;
}

type View =
  | { kind: "loading" | "guest" }
  | { kind: "library"; shelf: Shelf }
  | { kind: "recovery"; message: string; email?: string; csrf?: string };

export function App() {
  const [view, show] = useState<View>({ kind: "loading" });

  // Never send an old form to the account that now owns the shared cookie.
  async function recover(message: string) {
    show({ kind: "loading" });
    try {
      const csrf = await token();
      const { email } = await request<{ email: string }>("/auth/me");
      show({ kind: "recovery", message, email, csrf });
    } catch (e) {
      if (e instanceof Failure && e.status === 401) show({ kind: "guest" });
      else show({ kind: "recovery", message: "로그인 상태를 확인하지 못했습니다." });
    }
  }

  async function open() {
    show({ kind: "loading" });
    try {
      show({ kind: "library", shelf: await loadShelf() });
    } catch (e) {
      if (e instanceof Failure && e.status === 401) show({ kind: "guest" });
      else await recover("목록을 불러오지 못했습니다.");
    }
  }

  async function logout(csrf: string) {
    show({ kind: "loading" });
    try {
      await request("/auth/logout", csrf);
      show({ kind: "guest" });
    } catch {
      await recover("로그아웃하지 못했습니다. 현재 계정을 확인하세요.");
    }
  }

  useEffect(() => {
    void open();
    function restore(event: PageTransitionEvent) {
      if (event.persisted) location.reload();
    }
    window.addEventListener("pageshow", restore);
    return () => window.removeEventListener("pageshow", restore);
  }, []);

  if (view.kind === "library") {
    return <ToastProvider className="receipts"
      renderToast={({ message, dismissButton }) => <div className="masthead">
        <span><strong>책장</strong> · {message}</span>{dismissButton}
      </div>}>
      <Library initial={view.shelf}
        logout={() => logout(view.shelf.csrf)}
        denied={() => recover("저장 상태와 현재 계정을 확인하세요.")} />
    </ToastProvider>;
  }
  return <AppLayout header={<h1>책갈피</h1>} className="reader">
    {view.kind === "loading" && <Loading />}
    {view.kind === "guest" && <SignIn open={open} uncertain={() => recover(unavailable)} />}
    {view.kind === "recovery" && <>
      <Alert tone="error">{view.message}</Alert>
      {view.email && <p>현재 로그인 계정 {view.email}</p>}
      <button onClick={open}>다시 불러오기</button>
      {view.csrf && <button className="quiet" onClick={() => logout(view.csrf!)}>
        현재 계정 로그아웃
      </button>}
    </>}
  </AppLayout>;
}
