// Run from an isolated consumer with the example host dependencies (see README).
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { context } from "esbuild";
import { chromium } from "playwright-core";

const output = await mkdtemp(join(tmpdir(), "app-layout-"));
let build;
try {
  await writeFile(join(output, "index.html"), `<!doctype html><meta charset="utf-8">
  <link rel="icon" href="data:,"><link rel="stylesheet" href="/viewport.css">
  <div id="root"></div><script src="/viewport.js"></script>`);
  build = await context({
    entryPoints: ["tests/viewport.tsx"], bundle: true, jsx: "automatic", outdir: output,
  });
  const { port } = await build.serve({ host: "127.0.0.1", port: 0, servedir: output });
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    const errors = [];
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    page.on("pageerror", () => errors.push("page error"));
    page.on("console", msg => { if (msg.type() === "error") errors.push("console error"); });
    const toggle = page.getByRole("button");
    const panel = page.getByRole("complementary");
    const inbox = page.getByRole("link", { name: "수신함" });
    const sent = page.getByRole("link", { name: "보낸 편지함" });

    async function checkWidth() {
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      assert(await page.locator("main").evaluate(el => el.scrollWidth > el.clientWidth));
    }

    for (const width of [1280, 768, 767, 320]) {
      await page.setViewportSize({ width, height: 800 });
      const url = `http://127.0.0.1:${port}/`;
      await page.goto(url + "?empty");
      await page.locator(".mail main").waitFor();
      assert.equal(await page.locator("button, aside, nav").count(), 0);
      assert(await page.evaluate(() => document.querySelector("main").offsetWidth ===
        document.querySelector("header").offsetWidth));
      await checkWidth();

      await page.goto(url);
      await page.locator(".mail main").waitFor();
      await checkWidth();
      if (width < 768) {
        assert.match(await page.locator("body").ariaSnapshot(), /button "메뉴 열기"/);
        assert.equal(await toggle.getAttribute("aria-expanded"), "false");
        assert.equal(await page.getByRole("link").count(), 0);
        await page.keyboard.press("Tab");
        assert(await toggle.evaluate(el => el === document.activeElement));
        await page.keyboard.press("Space");
        await panel.waitFor();
        assert.match(await page.locator("body").ariaSnapshot(), /button "메뉴 닫기" \[expanded\]/);
        assert.equal(await toggle.getAttribute("aria-controls"), await panel.getAttribute("id"));
        await page.keyboard.press("Tab");
        assert(await inbox.evaluate(el => el === document.activeElement));
        await page.keyboard.press("Escape");
        await panel.waitFor({ state: "hidden" });
        assert(await toggle.evaluate(el => el === document.activeElement));
        await page.keyboard.press("Enter");
        await panel.waitFor();
        assert(await page.evaluate(() => document.querySelector("aside").getBoundingClientRect().bottom <
          document.querySelector("main").getBoundingClientRect().top));
        await checkWidth();
        await page.keyboard.press("Tab");
      } else {
        assert.equal(await toggle.count(), 0);
        assert.equal((await panel.boundingBox()).width, 192);
        assert(await page.evaluate(() => document.querySelector("aside").getBoundingClientRect().right + 12 ===
          document.querySelector("main").getBoundingClientRect().left));
        await inbox.focus();
      }
      assert.equal(await inbox.getAttribute("aria-current"), "page");
      const colors = el => [getComputedStyle(el).color, getComputedStyle(el).backgroundColor];
      assert.deepEqual(await inbox.evaluate(colors), ["rgb(12, 34, 56)", "rgb(210, 220, 230)"]);
      assert.deepEqual(await page.locator(".mail").evaluate(colors), ["rgb(24, 36, 48)", "rgb(250, 251, 252)"]);
      await page.keyboard.press("Tab");
      assert(await sent.evaluate(el => el === document.activeElement));
      await page.keyboard.press("Enter");
      await page.getByText("sent 1", { exact: true }).waitFor();
      assert.equal(page.url(), url);
      if (width < 768) {
        await panel.waitFor({ state: "hidden" });
        assert(await toggle.evaluate(el => el === document.activeElement));
        await toggle.click();
      }
      assert.equal(await sent.getAttribute("aria-current"), "page");
      assert.equal(await inbox.getAttribute("aria-current"), null);
      if (width < 768) {
        await page.setViewportSize({ width: 1024, height: 800 });
        await page.locator('button[aria-expanded="false"]').waitFor({ state: "attached" });
        await page.setViewportSize({ width, height: 800 });
        await panel.waitFor({ state: "hidden" });
      }
      assert.deepEqual(errors, []);
      console.log(`Chromium ${browser.version()} · ${width}px passed`);
    }
    const resize = width => page.setViewportSize({ width, height: 800 });
    const menu = page.getByRole("button", { name: "메뉴 열기" });
    const native = page.getByRole("link", { name: "본문 이동" });
    const header = page.getByRole("link", { name: "맨 위" });
    const main = page.getByRole("button", { name: "본문 작업" });
    const sidebar = page.getByRole("button", { name: "보조 작업" });
    const focused = locator => locator.evaluate(el => el === document.activeElement);

    await resize(320);
    await page.goto(`http://127.0.0.1:${port}/?native`);
    await menu.click();
    await page.keyboard.press("Tab");
    assert(await focused(native));
    await page.keyboard.press("Enter");
    await page.waitForURL(`http://127.0.0.1:${port}/?native#fragment`);
    await panel.waitFor({ state: "hidden" });
    assert(await focused(page.getByRole("heading", { name: "목적지" })));

    await resize(1280);
    await panel.waitFor();
    await header.focus();
    await page.keyboard.press("Tab");
    assert(await focused(native));
    for (const inside of [native, sidebar]) {
      await inside.focus();
      await resize(320);
      await panel.waitFor({ state: "hidden" });
      assert(await focused(menu), "collapsed panel must transfer focus to the toggle");
      await resize(1280);
      await panel.waitFor();
      assert(await focused(panel), "hidden toggle must transfer focus to the panel");
    }
    for (const outside of [header, main]) {
      await outside.focus();
      await resize(320);
      await panel.waitFor({ state: "hidden" });
      assert(await focused(outside));
      await resize(1280);
      await panel.waitFor();
      assert(await focused(outside));
    }
    assert.deepEqual(errors, []);
    console.log("Native fragment and breakpoint focus passed");
  } finally {
    await browser.close();
  }
} finally {
  await build?.dispose();
  await rm(output, { recursive: true, force: true });
}
