import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { App } from "./App";

test("keyboard validation, search, failed submission, recovery and logout", async () => {
  const user = userEvent.setup();
  const csrf = crypto.randomUUID();
  const rows = [{ id: 1, title: "바다" }, { id: 2, title: "산" }];
  vi.stubGlobal("fetch", async (path: string, init: RequestInit) => {
    if (path === "/auth/csrf") return Response.json({ csrf_token: csrf });
    if (init.method !== "POST") return Response.json({ email: "reader@example.org", books: rows });
    if (new Headers(init.headers).get("X-CSRF-Token") !== csrf) throw Error("CSRF");
    if (path === "/auth/logout") return new Response(null, { status: 204 });
    const { title } = JSON.parse(String(init.body));
    if (title === "산") return new Response(null, { status: 409 });
    return Response.json({ id: 3, title });
  });
  const view = render(<App />);
  try {
    const title = await screen.findByLabelText("책 제목");
    await user.click(screen.getByText("목록에 추가"));
    await screen.findByText("책 제목을 입력하세요.");
    expect(document.activeElement).toBe(title);
    await user.paste("\u0085");
    await user.keyboard("{Enter}");
    await screen.findByText("책 제목을 입력하세요.");
    expect(document.activeElement).toBe(title);
    await user.clear(title);
    const long = "📚".repeat(101);
    await user.paste(long);
    await user.keyboard("{Enter}");
    await screen.findByText("책 제목은 100자까지 입력하세요.");
    expect((title as HTMLInputElement).value).toBe(long);
    await user.clear(title);
    const search = screen.getByRole<HTMLInputElement>("searchbox");
    await user.type(search, "산");
    expect(screen.queryByText("바다")).toBeNull();
    await user.type(title, "산{Enter}");
    await screen.findByText("이미 목록에 있는 책입니다.");
    expect((title as HTMLInputElement).value).toBe("산");
    await user.clear(title);
    await user.type(title, "강{Enter}");
    await screen.findByText("목록에 추가했습니다.");
    expect(screen.getByLabelText("책 제목")).toBe(title);
    expect((title as HTMLInputElement).value).toBe("");
    expect(document.activeElement).toBe(title);
    expect(screen.getByRole("searchbox")).toBe(search);
    expect(search.value).toBe("산");
    expect(screen.queryByText("강")).toBeNull();
    await user.clear(search);
    await screen.findByText("강");
    expect(screen.getAllByRole("table")).toHaveLength(1);
    expect(screen.queryByRole("alert")).toBeNull();
    await user.click(screen.getByText("로그아웃"));
    await screen.findByLabelText("비밀번호");
    expect(screen.queryByRole("table")).toBeNull();
  } finally {
    view.unmount();
    vi.unstubAllGlobals();
  }
});

test.each([
  ["lost", " 강 ", "강"],
  ["next line", "\u0085강\u0085", "강"],
  ["BOM", "\ufeff강\ufeff", "\ufeff강\ufeff"],
  ["boundary", "\u0085" + "📚".repeat(100) + "\u0085", "📚".repeat(100)],
  ["duplicate", "\u0085강 ", "강"],
  ["unavailable", " 강\u0085", "강"],
  ["pending", " 강 ", "강"],
  ["rotated", " 강 ", "강"],
])("confirm a write by reading the current shelf (%s)", async (mode, input, expected) => {
  const user = userEvent.setup();
  let writes = 0;
  let reads = 0;
  let posted: string | undefined;
  vi.stubGlobal("fetch", async (path: string, init: RequestInit) => {
    if (path === "/auth/csrf") return Response.json({ csrf_token: crypto.randomUUID() });
    if (path === "/auth/me") return Response.json({ email: "next@example.org" });
    if (init.method === "POST") {
      writes++;
      posted = JSON.parse(String(init.body)).title;
      if (mode === "duplicate") return new Response(null, { status: 409 });
      if (mode === "pending") return new Response(null, { status: 503 });
      throw new TypeError();
    }
    reads++;
    if (mode === "unavailable" && reads === 2) return new Response(null, { status: 503 });
    return Response.json({
      email: writes && mode === "rotated" ? "next@example.org" : "first@example.org",
      books: writes && !(mode === "pending" && reads === 2) ? [{ id: 1, title: expected }] : [],
    });
  });
  const view = render(<App />);
  try {
    const title = await screen.findByLabelText<HTMLInputElement>("책 제목");
    await user.click(title);
    await user.paste(input);
    await user.keyboard("{Enter}");
    const retryRead = mode === "unavailable" || mode === "pending";
    if (retryRead) {
      const retry = await screen.findByText("저장 결과 확인");
      await screen.findByText(mode === "pending" ?
        "방금 제출한 제목이 아직 목록에 없습니다." : "저장 여부를 확인하지 못했습니다.");
      expect(title.value).toBe(input);
      await user.clear(title);
      await user.type(title, "산");
      await user.click(retry);
      expect(title.value).toBe("산");
    }
    if (mode === "rotated") {
      await screen.findByText(/현재 로그인 계정 next@example.org/);
      expect(screen.queryByRole("table")).toBeNull();
    } else {
      if (expected === "강") await screen.findByRole("cell", { name: "강" });
      expect((await screen.findByRole("cell")).textContent).toBe(expected);
      await screen.findByText(mode === "duplicate" ?
        "이미 목록에 있는 책입니다." : "목록에 같은 제목이 있음을 확인했습니다.");
    }
    expect(writes).toBe(1);
    expect(posted).toBe(expected);
    expect(reads).toBe(retryRead ? 3 : 2);
  } finally {
    view.unmount();
    vi.unstubAllGlobals();
  }
});

test("a rotated session never receives a rejected write automatically", async () => {
  const user = userEvent.setup();
  const old = crypto.randomUUID();
  const fresh = crypto.randomUUID();
  let writes = 0;
  vi.stubGlobal("fetch", async (path: string, init: RequestInit) => {
    if (path === "/auth/csrf") return Response.json({ csrf_token: writes ? fresh : old });
    if (path === "/auth/me") return Response.json({ email: "next@example.org" });
    if (init.method !== "POST") return Response.json({
      email: "first@example.org", books: [{ id: 1, title: "바다" }],
    });
    if (path === "/auth/logout") {
      if (new Headers(init.headers).get("X-CSRF-Token") !== fresh) throw Error("stale");
      return new Response(null, { status: 204 });
    }
    writes++;
    return new Response(null, { status: 403 });
  });
  const view = render(<App />);
  try {
    await user.type(await screen.findByLabelText("책 제목"), "산{Enter}");
    await screen.findByText(/현재 로그인 계정 next@example.org/);
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByLabelText("비밀번호")).toBeNull();
    expect(writes).toBe(1);
    await user.click(screen.getByText("현재 계정 로그아웃"));
    await screen.findByLabelText("비밀번호");
  } finally {
    view.unmount();
    vi.unstubAllGlobals();
  }
});

test.each(["table", "list"] as const)("same title queries and page boundaries in %s", async role => {
  const user = userEvent.setup();
  const titles = Array.from({ length: 9 }, (_, index) => "Book A" + index);
  const books = ["Other A", "Book B", ...[...titles].reverse()].map((title, id) => ({ id, title }));
  vi.stubGlobal("fetch", async (path: string) => Response.json(path === "/auth/csrf"
    ? { csrf_token: crypto.randomUUID() } : { email: "reader@example.org", books }));
  const view = render(<App />);
  try {
    const field = await screen.findByLabelText<HTMLInputElement>("책 제목");
    await user.type(field, "draft");
    const toggle = screen.getByRole("button", { name: "카드 보기" });
    if (role === "list") await user.click(toggle);
    screen.getByRole(role, { name: "읽을 책" });
    const rows = () => screen.queryAllByRole(role === "table" ? "cell" : "listitem")
      .map(node => node.textContent);
    const search = screen.getByRole("searchbox");
    await user.type(search, "book");
    expect(rows()).toEqual(["Book B", ...[...titles].reverse().slice(0, 7)]);
    await user.type(screen.getByLabelText("제목 필터"), "a");
    expect(rows()).toEqual([...titles].reverse().slice(0, 8));
    const sort = screen.getByRole("button", { name: role === "table" ? "제목" : "제목 정렬" });
    await user.click(sort);
    expect(rows()).toEqual(titles.slice(0, 8));
    await user.click(screen.getByText("다음"));
    expect(rows()).toEqual(titles.slice(8));
    expect(screen.getByText<HTMLButtonElement>("다음").disabled).toBe(true);
    if (role === "list") {
      expect(document.activeElement).toBe(screen.getByText("이전"));
      await user.keyboard("{Enter}");
      expect(document.activeElement).toBe(screen.getByText("다음"));
      await user.keyboard(" ");
      expect(rows()).toEqual(titles.slice(8));
    }
    await user.click(sort);
    expect(rows()).toEqual([...titles].reverse().slice(0, 8));
    await user.click(sort);
    await user.type(search, "x");
    expect(rows()).toEqual([]);
    await screen.findByText(/결과가 없습니다/);
    await user.click(toggle);
    expect(screen.getByLabelText("책 제목")).toBe(field);
    expect(field.value).toBe("draft");
    expect(screen.getByRole<HTMLInputElement>("searchbox").value).toBe("");
  } finally {
    view.unmount();
    vi.unstubAllGlobals();
  }
});

test.each(["table", "list"] as const)("announce a delayed save in the current %s view", async role => {
  const user = userEvent.setup();
  let resolve!: (response: Response) => void;
  const pending = new Promise<Response>(done => { resolve = done; });
  let writes = 0;
  vi.stubGlobal("fetch", async (path: string, init: RequestInit) => {
    if (path === "/auth/csrf") return Response.json({ csrf_token: crypto.randomUUID() });
    if (init.method !== "POST") return Response.json({ email: "reader@example.org", books: [] });
    writes++;
    return pending;
  });
  const view = render(<App />);
  try {
    const title = await screen.findByLabelText<HTMLInputElement>("책 제목");
    const toggle = screen.getByRole("button", { name: "카드 보기" });
    if (role === "table") await user.click(toggle);
    await user.type(title, "바다{Enter}");
    expect(writes).toBe(1);
    await user.click(toggle);
    expect(title.value).toBe("바다");
    resolve(Response.json({ id: 1, title: "바다" }, { status: 201 }));
    await screen.findByRole(role, { name: "읽을 책" });
    await screen.findByText("바다");
    const toast = () => screen.queryByRole("button", { name: "알림 닫기 목록에 추가했습니다." });
    const inline = () => screen.queryByText("목록에 추가했습니다.", { selector: '[role="status"]' });
    if (role === "list") expect(toast()).not.toBeNull();
    else expect(inline()).not.toBeNull();
    expect(role === "list" ? inline() : toast()).toBeNull();
    expect(writes).toBe(1);
    expect(title.value).toBe("");
    expect(document.activeElement).toBe(title);
  } finally {
    view.unmount();
    vi.unstubAllGlobals();
  }
});
