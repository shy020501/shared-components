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
    const long = "📚".repeat(101);
    await user.paste(long);
    await user.keyboard("{Enter}");
    await screen.findByText("책 제목은 100자까지 입력하세요.");
    expect((title as HTMLInputElement).value).toBe(long);
    await user.clear(title);
    await user.type(screen.getByRole("searchbox"), "산");
    expect(screen.queryByText("바다")).toBeNull();
    await user.type(title, "산{Enter}");
    await screen.findByText("이미 목록에 있는 책입니다.");
    expect((title as HTMLInputElement).value).toBe("산");
    await user.clear(title);
    await user.type(title, "강{Enter}");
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
