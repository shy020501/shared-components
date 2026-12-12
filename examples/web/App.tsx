import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AppLayout } from "@shared-components/app-layout";
import { DataTable } from "@shared-components/data-table";
import { Alert, Loading } from "@shared-components/feedback";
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

function BookFields({ fields, saved, busy }: {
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
  return <>
    <label ref={label}>책 제목<input disabled={busy}
      {...fields.register("title", { validate: value => {
        const title = bookTitle(value);
        if (!title) return "책 제목을 입력하세요.";
        return Array.from(title).length <= 100 || "책 제목은 100자까지 입력하세요.";
      } })} /></label>
    <button type="submit" disabled={busy}>목록에 추가</button>
  </>;
}

function Library({ initial, logout, denied }: {
  initial: Shelf;
  logout: () => void;
  denied: () => void;
}) {
  const [books, setBooks] = useState(initial.books);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<Book>();
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState("");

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
        setNotice(duplicate ? "" : "목록에 같은 제목이 있음을 확인했습니다.");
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
    setNotice("");
    setPending("");
    try {
      const book = await request<Book>("/api/books", initial.csrf, { title });
      setBooks([book, ...books]);
      setSaved(book);
      setNotice("목록에 추가했습니다.");
    } catch (e) {
      if (e instanceof Failure && [401, 403].includes(e.status)) return denied();
      if (!(e instanceof Failure) || e.status >= 500 || e.status === 409) {
        await confirmTitle(title, e instanceof Failure && e.status === 409);
      } else setError(unavailable);
    } finally { setBusy(false); }
  }
  return <>
    <div className="account">{initial.email}
      <button className="quiet" disabled={busy} onClick={logout}>로그아웃</button>
    </div>
    <h2>나의 독서 목록</h2>
    {error && <Alert tone="error">{error}</Alert>}
    {notice && <Alert tone="success">{notice}</Alert>}
    {pending && <button disabled={busy} onClick={() => confirmTitle(pending)}>저장 결과 확인</button>}
    <Form defaultValues={{ title: "" }} onSubmit={add}>
      {fields => <BookFields fields={fields} saved={saved} busy={busy} />}
    </Form>
    <DataTable rows={books} getRowId={book => book.id}
      caption="읽을 책" pageSize={8}
      columns={[{ id: "title", title: "제목", accessor: book => book.title, sortable: true }]} />
  </>;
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

  return <AppLayout header={<h1>책갈피</h1>} className="reader">
    {view.kind === "loading" && <Loading />}
    {view.kind === "guest" && <SignIn open={open} uncertain={() => recover(unavailable)} />}
    {view.kind === "library" && <Library initial={view.shelf}
      logout={() => logout(view.shelf.csrf)}
      denied={() => recover("저장 상태와 현재 계정을 확인하세요.")} />}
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
