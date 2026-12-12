import { randomBytes } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";

export async function exercise({ browser, up, restart, remember, output, check, stage }) {
  const password = randomBytes(24).toString("hex");
  const reader = "reader@example.org";
  remember(password);
  const contexts = [];
  const captures = [];
  let sameOrigin = 0;
  let pageErrors = 0;
  async function newPage() {
    const context = await browser.newContext();
    contexts.push(context);
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    page.on("pageerror", () => { pageErrors++; });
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
      })().catch(() => { pageErrors++; }));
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
  stage("Submit, search and recover from server validation by keyboard");
  for (const title of ["바다", "산"]) {
    await field.fill(title);
    await field.press("Enter");
    await row(title).waitFor();
    check(await page.getByRole("table").count() === 1);
  }
  await field.fill("산");
  await field.press("Enter");
  await page.getByText("이미 목록에 있는 책입니다.").waitFor();
  check(await field.inputValue() === "산");
  const search = page.getByRole("searchbox");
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
  origin = await restart(page, false);
  await row("바다").waitFor();
  await row("산").waitFor();
  check((await session(page)).value === saved.value);
  await other.goto(origin);
  await other.getByText("결과가 없습니다.").waitFor();
  await storage(other);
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
