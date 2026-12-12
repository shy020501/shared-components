import { randomBytes } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";

export async function exercise({ browser, policy, up, restart, outage, remember, output, check, stage }) {
  const password = randomBytes(24).toString("hex");
  const reader = "reader@example.org";
  remember(password);
  const contexts = [];
  const captures = [];
  let sameOrigin = 0;
  let pageErrors = 0;
  async function newPage(shared) {
    const context = shared ?? await browser.newContext();
    if (!shared) contexts.push(context);
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    page.on("pageerror", () => { console.error("Unexpected page exception"); pageErrors++; });
    page.on("console", message => output.push(message.text()));
    page.on("request", request => output.push(request.url()));
    page.on("response", response => {
      if (response.url().endsWith("/api/books")) console.log("books", response.request().method(), response.status());
      if (!response.url().endsWith("/auth/csrf") || !response.ok()) return;
      captures.push((async () => {
        const site = await response.request().headerValue("sec-fetch-site");
        check(site === "same-origin");
        sameOrigin++;
        remember((await response.json()).csrf_token);
      })().catch(error => { console.error("CSRF check failed", error.stack?.match(/https\.mjs:\d+/g)); pageErrors++; }));
    });
    return page;
  }
  async function storage(page) {
    output.push(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage, location.href])));
    check(await page.evaluate(() => !document.cookie && !localStorage.length && !sessionStorage.length));
  }
  async function session(page) {
    const cookies = await page.context().cookies();
    check(cookies.length === 1);
    const [cookie] = cookies;
    check(cookie.name === "__Host-session" && cookie.secure && cookie.httpOnly &&
      cookie.sameSite === "Strict" && cookie.path === "/" && cookie.domain === "127.0.0.1" &&
      cookie.expires === -1);
    remember(cookie.value);
    return cookie;
  }
  const button = (page, name) => page.getByRole("button", { name, exact: true });
  async function credentials(page, email, value = password) {
    await page.getByLabel("이메일").fill(email);
    await page.keyboard.press("Tab");
    check(await page.getByLabel("비밀번호").evaluate(el => el === document.activeElement));
    await page.keyboard.type(value);
    await page.keyboard.press("Enter");
  }
  async function register(page, email) {
    const before = await session(page);
    await button(page, "회원가입").click();
    await credentials(page, email);
    await page.getByText("가입 요청을 접수했습니다.", { exact: false }).waitFor();
    check(await status(page, "/api/books") === 401);
    const invalid = randomBytes(20).toString("hex");
    remember(invalid);
    await credentials(page, email, invalid);
    await page.getByText("이메일과 비밀번호를 확인하세요.").waitFor();
    await page.getByLabel("비밀번호").clear();
    await login(page, email);
    const cookie = await session(page);
    check(cookie.value !== before.value);
    return cookie;
  }
  async function login(page, email) {
    await credentials(page, email);
    await button(page, "로그아웃").waitFor();
    await session(page);
    await page.getByText(email, { exact: false }).waitFor();
    await storage(page);
  }
  async function status(page, path, post = false) {
    return page.evaluate(async ({ path, post }) => {
      const response = await fetch(path, post ? {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "금지" }),
      } : {});
      return response.status;
    }, { path, post });
  }

  async function compareViews(page) {
    stage("Compare table and card controls with the second account");
    const titles = Array.from({ length: 9 }, (_, i) => "River A" + i);
    const field = page.getByLabel("책 제목");
    const search = page.getByRole("searchbox", { name: "검색" });
    const filter = page.getByLabel("제목 필터");
    const toggle = button(page, "카드 보기");
    const logout = button(page, "로그아웃");
    const size = width => page.setViewportSize({ width, height: 800 });
    async function focused(control) {
      await control.waitFor();
      check(await control.evaluate(el => el === document.activeElement &&
        el.matches(":focus-visible") && getComputedStyle(el).outlineStyle !== "none"));
    }
    async function submit(title) {
      await field.fill(title);
      await field.press("Enter");
    }
    const saved = () => page.waitForFunction(() => document.activeElement?.name === "title" &&
      document.activeElement.value === "");
    const close = button(page, "알림 닫기 목록에 추가했습니다.");
    const inline = page.getByRole("main").getByText("목록에 추가했습니다.", { exact: true });
    async function switchDuringSave(title, toCards) {
      // Hold the actual 201 response until the other view is visible.
      await page.evaluate(() => {
        const original = window.fetch;
        window.fetch = async (path, init) => {
          if (path !== "/api/books" || init?.method !== "POST") return original(path, init);
          window.fetch = original;
          const response = await original(path, init);
          if (response.status === 201) await new Promise(resolve => { window.releaseSave = resolve; });
          return response;
        };
      });
      await submit(title);
      await page.waitForFunction(() => !!window.releaseSave);
      await toggle.press("Space");
      await page.getByRole(toCards ? "list" : "table", { name: "읽을 책" }).waitFor();
      check(await field.isDisabled() && await field.inputValue() === title);
      await page.evaluate(() => {
        window.releaseSave();
        delete window.releaseSave;
      });
      await saved();
      await (toCards ? close : inline).waitFor();
      check(!await (toCards ? inline : close).count());
      await focused(field);
    }
    const original = [titles[2], titles[0], titles[1], ...titles.slice(3)];
    for (const title of original.slice(0, 8)) {
      await submit(title);
      await saved();
    }
    stage("Switch views before receiving the ninth and tenth save results");
    await toggle.press("Space");
    await switchDuringSave(original[8], false);
    await switchDuringSave("Forest A", true);
    await toggle.press("Space");
    await close.waitFor({ state: "hidden" });
    await submit("River B");
    await saved();
    for (const cards of [false, true]) {
      await size(1280);
      if (cards) {
        await toggle.press("Space");
        await focused(toggle);
        check(await toggle.getAttribute("aria-pressed") === "true");
        await page.keyboard.press("Tab");
        await focused(page.getByRole("link", { name: "새 책 등록" }));
        await size(679);
        const menu = button(page, "메뉴 열기");
        await focused(menu);
        await page.keyboard.press("Enter");
        await page.keyboard.press("Tab");
        await focused(page.getByRole("link", { name: "새 책 등록" }));
        await page.keyboard.press("Escape");
        await focused(menu);
        await size(680);
        await focused(page.getByRole("complementary"));
        await page.keyboard.press("Tab");
        await page.keyboard.press("Enter");
        await focused(field);
      }
      const collection = page.getByRole(cards ? "list" : "table", { name: "읽을 책" });
      await collection.waitFor();
      const tree = await page.getByRole("main").ariaSnapshot();
      check(tree.includes(cards ? 'list "읽을 책"' : 'table "읽을 책"'));
      check(tree.includes('searchbox "검색"') && tree.includes('textbox "제목 필터"'));
      const rows = collection.getByRole(cards ? "listitem" : "cell");
      const sort = button(page, cards ? "제목 정렬" : "제목");
      async function expectTitles(expected) {
        check(JSON.stringify(await rows.allTextContents()) === JSON.stringify(expected));
      }
      await search.fill("river");
      await expectTitles(["River B", ...original.toReversed().slice(0, 7)]);
      await page.keyboard.press("Tab");
      await focused(filter);
      await page.keyboard.type("a");
      await expectTitles(original.toReversed().slice(0, 8));
      await size(320);
      check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await sort.press("Enter");
      await focused(sort);
      await expectTitles(titles.slice(0, 8));
      if (cards) await page.getByRole("status").filter({ hasText: "제목 오름차순" }).waitFor();
      else check(await page.getByRole("columnheader").getAttribute("aria-sort") === "ascending");
      check(await button(page, "이전").isDisabled());
      if (cards) {
        await page.keyboard.press("Tab");
        await focused(button(page, "다음"));
        await page.keyboard.press("Enter");
      } else await button(page, "다음").press("Enter");
      await expectTitles(titles.slice(8));
      check(await button(page, "다음").isDisabled());
      if (cards) {
        await focused(button(page, "이전"));
        await page.keyboard.press("Space");
      } else await button(page, "이전").press("Space");
      await expectTitles(titles.slice(0, 8));
      if (cards) await focused(button(page, "다음"));
      await sort.press("Space");
      await expectTitles(titles.toReversed().slice(0, 8));
      await sort.press("Enter");
      await expectTitles(original.toReversed().slice(0, 8));
      await search.fill("none");
      await page.getByRole("status").filter({ hasText: "결과가 없습니다." }).waitFor();
      await expectTitles([]);
      await filter.clear();
      await search.clear();
      await expectTitles(["River B", "Forest A", ...titles.toReversed().slice(0, 6)]);
    }
    stage("Card validation, resubmission, notification and logout dialog");
    await submit(" ");
    await page.getByRole("alert").getByText("책 제목을 입력하세요.").waitFor();
    await focused(field);
    check(await field.getAttribute("aria-invalid") === "true");
    check(await field.evaluate(el => el.getAttribute("aria-describedby").split(" ")
      .map(id => document.getElementById(id).textContent).join(" ").includes("100자까지 입력하세요. 책 제목을 입력하세요.")));
    await submit("River B");
    await page.getByRole("alert").filter({ hasText: "이미 목록에 있는 책입니다." }).waitFor();
    check(await field.inputValue() === "River B");
    await search.fill("moon");
    await submit("Moon");
    await page.getByRole("listitem").filter({ hasText: /^Moon$/ }).waitFor();
    await focused(field);
    check(await field.inputValue() === "" && await search.inputValue() === "moon");
    await close.press("Enter");
    await focused(field);
    await logout.press("Enter");
    const dialog = page.getByRole("dialog", { name: "로그아웃할까요?" });
    await dialog.waitFor();
    check((await dialog.ariaSnapshot()).includes("저장하지 않은 제목"));
    await focused(button(page, "취소"));
    await page.keyboard.press("Shift+Tab");
    await focused(button(page, "로그아웃 확인"));
    await page.keyboard.press("Tab");
    await focused(button(page, "취소"));
    await page.keyboard.press("Escape");
    await focused(logout);
    await page.keyboard.press("Enter");
    await button(page, "로그아웃 확인").press("Enter");
    await button(page, "로그인").waitFor();
    check(!await page.getByRole("listitem").count() && await status(page, "/api/books") === 401);
    await storage(page);
  }

  const page = await newPage();
  let origin = await up(page);
  stage("Register, log in, check session rotation and CSRF");
  await button(page, "로그인").waitFor();
  const saved = await register(page, reader);
  check(await status(page, "/api/books", true) === 403);
  check(await status(page, "/auth/logout", true) === 403);
  check(await status(page, "/auth/me") === 200);
  const field = page.getByLabel("책 제목");
  const row = title => page.getByRole("cell", { name: title, exact: true });
  const search = page.getByRole("searchbox");
  stage("Submit, search and recover from server validation by keyboard");
  for (const title of ["바다", "산"]) {
    if (title === "산") await search.fill("바다");
    await field.fill(title);
    await field.press("Enter");
    await page.waitForFunction(() => document.activeElement?.name === "title" &&
      document.activeElement.value === "");
    if (title === "산") {
      check(await search.inputValue() === "바다" && !(await row("산").count()));
      await search.clear();
    }
    await row(title).waitFor();
    check(await page.getByRole("table").count() === 1);
  }
  await field.fill("산");
  await field.press("Enter");
  await page.getByText("이미 목록에 있는 책입니다.").waitFor();
  check(await field.inputValue() === "산");
  await search.fill("바다");
  await row("산").waitFor({ state: "hidden" });
  await row("바다").waitFor();
  await storage(page);
  await page.reload();
  await row("산").waitFor();
  check((await session(page)).value === saved.value);
  stage("Second account cannot read first account's books");
  const other = await newPage();
  await other.goto(origin);
  await button(other, "로그인").waitFor();
  await register(other, "other@example.org");
  await other.getByText("결과가 없습니다.").waitFor();
  await storage(other);
  stage("Check login threshold before and after restart");
  const probe = await newPage();
  await probe.goto(origin);
  const limited = policy === "limited";
  async function failedLogin(expected) {
    await probe.getByLabel("비밀번호").clear();
    const response = probe.waitForResponse(r => r.url().endsWith("/auth/login"));
    await credentials(probe, "throttle@example.org");
    const result = await response;
    check(result.status() === expected);
    if (expected === 429) {
      const retry = Number(await result.headerValue("retry-after"));
      check(retry > 0 && retry <= (limited ? 900 : 600));
      await probe.getByRole("alert").getByText(/시도 횟수를 초과/).waitFor();
    }
  }
  for (let i = 0; i < (limited ? 3 : 5); i++) await failedLogin(401);
  await failedLogin(429);
  check(await status(probe, "/auth/me") === 401);
  origin = await restart(page, false);
  await probe.goto(origin);
  await failedLogin(429);
  await storage(probe);
  await row("바다").waitFor();
  await row("산").waitFor();
  check((await session(page)).value === saved.value);
  await other.goto(origin);
  await other.getByText("결과가 없습니다.").waitFor();
  await storage(other);
  await compareViews(other);
  await outage(page, status);
  check((await session(page)).value === saved.value);
  stage("Recover a committed book after losing its 201 response");
  await page.evaluate(() => {
    const original = window.fetch;
    window.fetch = async (path, options) => {
      if (path !== "/api/books" || options?.method !== "POST") return original(path, options);
      window.fetch = original;
      const response = await original(path, options);
      if (response.status !== 201) return response;
      await response.arrayBuffer();
      throw new TypeError();
    };
  });
  const writes = [];
  const observe = request => {
    if (request.method() === "POST" && request.url().endsWith("/api/books")) writes.push(1);
  };
  page.on("request", observe);
  await field.fill("\u0085강\u0085");
  await field.press("Enter");
  await page.getByText("목록에 같은 제목이 있음을 확인했습니다.").waitFor();
  await row("강").waitFor();
  page.off("request", observe);
  check(writes.length === 1 && await row("강").count() === 1);
  check(await row("강").textContent() === "강");
  stage("Unicode title limits and request size");
  const oversized = "📚".repeat(101);
  await field.fill(oversized);
  await field.press("Enter");
  await page.getByText("책 제목은 100자까지 입력하세요.").waitFor();
  check(await field.inputValue() === oversized);
  for (const length of [51, 100]) {
    const title = "📚".repeat(length);
    await field.fill(title);
    await field.press("Enter");
    await row(title).waitFor();
  }
  check(await page.evaluate(async () => (await fetch("/auth/login", {
    method: "POST", body: " ".repeat(32769),
  })).status) === 413);
  check(await status(page, "/auth/me") === 200);
  stage("Logout and reject replay of the original cookie");
  await button(page, "로그아웃").focus();
  await page.keyboard.press("Enter");
  await button(page, "로그인").waitFor();
  check(!(await page.context().cookies()).length && !await page.locator("table").count());
  await page.context().addCookies([saved]);
  check(await status(page, "/auth/me") === 401 && await status(page, "/api/books") === 401);
  await page.reload();
  await button(page, "로그인").waitFor();
  await storage(page);
  const tab = await newPage(page.context());
  await tab.goto(origin);
  await button(tab, "로그인").waitFor();
  stage("Recover after a successful login followed by an unavailable list");
  // Intercept only this fetch. Network routing can hide browser-generated
  // Sec-Fetch-Site on the simultaneous real CSRF requests from Playwright.
  await page.evaluate(() => {
    const original = window.fetch;
    window.fetch = (path, options) => {
      if (path !== "/api/books") return original(path, options);
      window.fetch = original;
      return Promise.resolve(new Response(null, { status: 503 }));
    };
  });
  await credentials(page, reader);
  await page.getByText("목록을 불러오지 못했습니다.").waitFor();
  await button(page, "현재 계정 로그아웃").waitFor();
  check(!await page.locator("input[type=password]").count());
  check(await status(page, "/auth/me") === 200);
  await session(page);
  await button(page, "다시 불러오기").click();
  await row("산").waitFor();
  stage("Stale logout after a different account logs in on the second tab");
  const editor = await newPage(page.context());
  await editor.goto(origin);
  await editor.getByRole("cell", { name: "산", exact: true }).waitFor();
  await login(tab, "other@example.org");
  await tab.getByRole("cell", { name: "Moon" }).waitFor();
  // Existing DOM can be stale until a protected request. Never replay it.
  await row("산").waitFor();
  const denied = editor.waitForResponse(r => r.url().endsWith("/api/books") && r.request().method() === "POST");
  await editor.getByLabel("책 제목").fill("금지");
  await editor.getByLabel("책 제목").press("Enter");
  check((await denied).status() === 403);
  await editor.getByText("현재 로그인 계정 other@example.org").waitFor();
  check(!await editor.locator("table, input[name=title]").count());
  await storage(editor);
  await tab.reload();
  await tab.getByRole("cell", { name: "Moon" }).waitFor();
  check(await tab.evaluate(async () => {
    const { books } = await (await fetch("/api/books")).json();
    return books.length === 12 && !books.some(book => ["산", "금지"].includes(book.title));
  }));
  const rotated = await session(tab);
  const stale = page.waitForResponse(r => r.url().endsWith("/auth/logout"));
  await button(page, "로그아웃").click();
  check((await stale).status() === 403);
  await page.getByText("로그아웃하지 못했습니다. 현재 계정을 확인하세요.").waitFor();
  await page.getByText("현재 로그인 계정 other@example.org").waitFor();
  check(!await page.locator("table, input[type=password]").count());
  check(await status(page, "/auth/me") === 200);
  await storage(page);
  const retry = page.waitForResponse(r => r.url().endsWith("/auth/logout"));
  await button(page, "현재 계정 로그아웃").click();
  check((await retry).status() === 204);
  await button(page, "로그인").waitFor();
  check(!(await page.context().cookies()).length);
  await page.context().addCookies([rotated]);
  check(await status(tab, "/auth/me") === 401 && await status(page, "/api/books") === 401);
  await tab.reload();
  await button(tab, "로그인").waitFor();
  await storage(tab);
  await restart(page, true);
  await button(page, "로그인").waitFor();
  await login(page, reader);
  await row("산").waitFor();
  await wait(4500);
  check(await status(page, "/auth/me") === 401 && await status(page, "/api/books") === 401);
  await field.fill("금지");
  await field.press("Enter");
  await button(page, "로그인").waitFor();
  check(!await page.locator("table").count());
  await login(page, reader);
  await row("산").waitFor();
  check(!await row("금지").count());
  await storage(page);
  await Promise.all(captures);
  check(sameOrigin >= 6 && !pageErrors);
  for (const context of contexts) await context.close();
  console.log("Same-origin CSRF responses", sameOrigin);
}
