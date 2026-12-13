// Run in a standalone host for each import mode (README).
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { context } from "esbuild";
import { chromium } from "playwright-core";

async function exercise(page, url, cards, width) {
  await page.setViewportSize({ width, height: 800 });
  await page.goto(url + (cards ? "?cards" : "?table"));
  const show = state => page.evaluate(state => window.show(state), state);
  const role = (role, name) => page.getByRole(role, { name, exact: true });
  const status = page.getByRole("status");
  const search = role("searchbox", cards ? "도서 검색" : "검색");
  const filter = role("textbox", cards ? "제목 필터" : "도서명 필터");
  const sort = role("button", cards ? "재고 정렬" : "재고");
  const snapshots = [];
  const press = key => page.keyboard.press(key);
  async function focused(control) {
    assert(await control.evaluate(el => el.matches(":focus-visible") &&
      getComputedStyle(el).outlineStyle !== "none"));
  }
  async function check(ids, count, position, order = "입력 순서") {
    const visible = await page.getByRole(cards ? "heading" : "cell").allTextContents();
    const keys = visible.filter(value => !value.endsWith("권"));
    assert.deepEqual(keys, ids);
    const summary = count ? `총 ${count}건 · ${position} 페이지`
      : cards ? "일치하는 도서 없음" : "결과가 없습니다.";
    assert.equal(await status.textContent(), cards ? `${order} · ${summary}` : summary);
    assert.equal(await page.getByRole("navigation").count(), count ? 1 : 0);
    if (cards && count) {
      assert.equal(await role("button", position[0] + "페이지").getAttribute("aria-current"), "page");
    } else if (!cards) {
      const direction = { "오름차순": "ascending", "내림차순": "descending" }[order] ?? null;
      assert.equal(await page.getByRole("columnheader", { name: "재고" }).getAttribute("aria-sort"), direction);
    }
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    snapshots.push([keys, count, position, order]);
  }

  await search.waitFor();
  await check(["Ax1", "Bx2"], 7, "1 / 4");
  const tree = await page.locator("body").ariaSnapshot();
  assert.match(tree, cards ? /list "도서 목록"/ : /table "도서 재고"/);
  assert.match(tree, cards ? /button "재고 정렬"/ : /columnheader "재고"/);
  assert.match(tree, /navigation ".*페이지 이동"/);
  if (cards) {
    const lefts = await page.getByRole("listitem").evaluateAll(items =>
      items.map(item => item.getBoundingClientRect().left));
    assert.equal(lefts[0] === lefts[1], width === 320);
  }
  await press("Tab");
  await focused(search);
  await press("x");
  await check(["Ax1", "Bx2"], 6, "1 / 3");
  await press("Tab");
  await focused(filter);
  await press("a");
  await check(["Ax1", "Ax3"], 5, "1 / 3");
  await press("Tab");
  await focused(sort);
  await press("Enter");
  await check(["Ax3", "Ax5"], 5, "1 / 3", "오름차순");
  await focused(sort);
  await press("Space");
  await check(["Ax1", "Ax6"], 5, "1 / 3", "내림차순");
  await press("Enter");
  await check(["Ax1", "Ax3"], 5, "1 / 3");
  await press("Space");
  await press("Tab");
  if (cards) await press("Tab");
  const next = role("button", cards ? "2페이지" : "다음");
  await focused(next);
  await press("Enter");
  await focused(next);
  await check(["Ax7", "Ax6"], 5, "2 / 3", "오름차순");
  if (cards) await press("Tab");
  await press("Space");
  await check(["Ax1"], 5, "3 / 3", "오름차순");
  if (cards) await focused(role("button", "3페이지"));
  await show("short");
  if (cards) await focused(next);
  await check(["Ax1"], 3, "2 / 2", "오름차순");
  await show("full");
  await check(["Ax7", "Ax6"], 5, "2 / 3", "오름차순");
  if (cards) {
    await focused(next);
    await press("Shift+Tab");
    await focused(role("button", "1페이지"));
    await press("Shift+Tab");
    await press("Shift+Tab");
    await focused(filter);
  } else {
    await filter.focus();
  }
  await press("End");
  await press("z");
  await check([], 0, "", "오름차순");
  await focused(filter);
  await press("Backspace");
  await check(["Ax3", "Ax5"], 5, "1 / 3", "오름차순");
  await show("loading");
  assert.equal(await status.textContent(), cards ? "도서 조회 중…" : "불러오는 중…");
  assert.equal(await search.count(), 0);
  await show("error");
  assert.equal(await page.getByRole("alert").textContent(), "<b>실패</b>");
  assert.equal(await status.count(), 0);
  await show("full");
  await check(["Ax1", "Bx2"], 7, "1 / 4");
  if (cards) {
    // A page removed by the host must not strand keyboard focus on the body.
    await page.goto(url + "?cards");
    await search.waitFor();
    for (let i = 0; i < 7; i++) await press("Tab");
    await focused(role("button", "4페이지"));
    await press("Enter");
    assert.equal(await role("button", "4페이지").getAttribute("aria-current"), "page");
    await show("short");
    const third = role("button", "3페이지");
    await focused(third);
    assert.equal(await third.getAttribute("aria-current"), "page");
    await show("empty");
    await focused(search);
    await show("full");
    await press("Tab");
    await show("short");
    await focused(filter);
  }
  await show("duplicate");
  await page.getByText("DataTable requires unique, non-empty IDs", { exact: true }).waitFor();
  return snapshots;
}

const output = await mkdtemp(join(tmpdir(), "data-table-"));
let build, browser;
try {
  await writeFile(join(output, "index.html"), `<!doctype html><meta charset="utf-8">
    <link rel="icon" href="data:,"><link rel="stylesheet" href="/consumer.css">
    <div id="root"></div><script src="/consumer.js"></script>`);
  build = await context({ entryPoints: ["consumer.tsx"], bundle: true, jsx: "automatic", outdir: output });
  const { port } = await build.serve({ host: "127.0.0.1", port: 0, servedir: output });
  const url = `http://127.0.0.1:${port}/`;
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", msg => { if (msg.type() === "error") errors.push(msg.text()); });
  for (const width of [1280, 320]) {
    const table = await exercise(page, url, false, width);
    const cards = await exercise(page, url, true, width);
    assert.deepEqual(table, cards);
    assert.deepEqual(errors, []);
    console.log(`Chromium ${browser.version()} · ${width}px · ${table.length} matching states`);
  }
} finally {
  await browser?.close();
  await build?.dispose();
  await rm(output, { recursive: true, force: true });
}
