import assert from "node:assert/strict";
import { existsSync, readlinkSync } from "node:fs";
import { createServer } from "node:http";
import { build } from "esbuild";
import { chromium } from "playwright-core";

if (process.env.ORIGINAL) {
  assert(!existsSync(process.env.ORIGINAL + "/registry.yaml"));
  assert(!existsSync(process.env.STAGE + "/registry.yaml"));
  assert.notEqual(readlinkSync("/proc/self/ns/net"), process.env.NET);
}
const { outputFiles } = await build({
  entryPoints: ["tests/demo.tsx"], bundle: true, format: "esm", jsx: "automatic",
  write: false, outdir: "dist", define: { "process.env.NODE_ENV": '"production"' },
});
const files = new Map(outputFiles.map(file => ["/" + file.path.split(/[\\/]/).pop(), file.contents]));
const server = createServer(({ url }, res) => {
  if (url === "/") return res.end('<!doctype html><meta charset="utf-8"><style>.trip { --sc-dtp-accent: #673883 }</style><link rel="icon" href="data:,"><link rel="stylesheet" href="demo.css"><div id="root"></div><script type="module" src="demo.js"></script>');
  if (!files.has(url)) return res.writeHead(404).end();
  res.setHeader("Content-Type", url.endsWith(".js") ? "text/javascript" : "text/css");
  res.end(files.get(url));
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const errors = [];
const start = "2011-12-29";
const end = "2011-12-30";
const period = { start, end };
const host = "http://127.0.0.1:" + server.address().port;

async function exercise(timezoneId, locale, extended) {
  const width = (extended === (locale === "ko-KR")) ? 320 : 1120;
  const page = await browser.newPage({ timezoneId, locale, viewport: { width, height: 850 }, hasTouch: true });
  page.setDefaultTimeout(4000);
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  await page.goto(host);
  const english = locale === "en-US";
  const press = key => page.keyboard.press(key);
  const root = page.locator("#root");
  const opener = root.getByRole("button").first();
  const action = name => root.getByRole("button", { name, exact: true });
  function named(slot, label) {
    return action(extended ? slot + " " + label : label);
  }
  const apply = named("Confirm trip", english ? "Apply" : "적용");
  const clear = action(english ? "Clear" : "초기화");
  const status = root.getByRole("status");
  const previous = named("PREVIOUS", english ? "Previous month" : "이전 달");
  const next = named("NEXT", english ? "Next month" : "다음 달");
  const full = new Intl.DateTimeFormat(locale, { dateStyle: "full", timeZone: "UTC" });
  const day = date => action(full.format(Date.UTC(...date)));
  const focused = locator => locator.evaluate(el => document.activeElement === el);
  const calls = () => page.evaluate(() => window.calls);
  async function open(mode, value, bounds = {}) {
    await page.evaluate(({ options, extended }) => {
      window.show(null);
      window.show(options, extended);
    }, { options: { label: "Trip", mode, locale, value, ...bounds }, extended });
    await opener.focus();
    await press("Enter");
    assert.equal(await opener.getAttribute("aria-expanded"), "true");
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (extended) {
      assert.equal(await root.locator("section > :first-child button").count(), 3);
      assert.equal(await opener.evaluate(el => getComputedStyle(el.parentElement).getPropertyValue("--sc-dtp-accent").trim()), "#673883");
      assert.equal(await opener.locator("b").textContent(), "OPEN");
    }
  }
  async function commit(value) {
    assert.deepEqual(await calls(), []);
    for (let step = 0; step < 10 && !await focused(apply); step++) {
      await press(extended ? "Shift+Tab" : "Tab");
    }
    assert(await focused(apply));
    await press("Enter");
    assert.deepEqual(await calls(), [value]);
    assert(await focused(opener));
    assert.equal(await opener.getAttribute("aria-expanded"), "false");
  }

  for (const mode of ["date", "range"]) {
    const range = mode === "range";
    await open(mode, range ? period : start);
    const ax = await root.ariaSnapshot();
    const cancel = named("CANCEL", english ? "Cancel" : "취소");
    for (const control of [opener, previous, next, apply, cancel, clear]) {
      const visible = (await control.innerText()).trim();
      const accessible = await control.ariaSnapshot();
      if (visible) assert(accessible.includes('button "' + visible), accessible);
      else assert.equal(await control.locator("svg").count(), 1);
    }
    for (const n of [29, 30, 31]) {
      const label = full.format(Date.UTC(2011, 11, n));
      assert.equal(ax.split('button "' + label + '"').length, 2);
      assert.equal(await action(label).count(), 1);
      assert.match(await action(label).textContent(), new RegExp("^" + n));
    }
    assert(await focused(day([2011, 11, 29])));
    if (range) await press("Enter");
    for (const [key, n] of [["ArrowRight", 30], ["ArrowRight", 31], ["ArrowLeft", 30]]) {
      await press(key);
      const cell = day([2011, 11, n]);
      assert(await focused(cell));
      assert.notEqual(await cell.evaluate(el => getComputedStyle(el).outlineStyle), "none");
    }
    await press("Enter");
    assert.match(await status.textContent(), /30/);
    if (range) {
      for (const n of [29, 30, 31]) {
        assert.equal(await day([2011, 11, n]).getAttribute("aria-pressed"), String(n !== 31));
      }
    } else {
      assert.match(await root.ariaSnapshot(), /gridcell .*30.*\[selected\]/);
      await page.waitForFunction(() => document.querySelector("[data-live-announcer]")?.textContent.includes("30"));
    }
    await commit(range ? period : end);
    await open(mode, range ? period : start);
    if (range) await day([2011, 11, 29]).click();
    await day([2011, 11, 30]).click();
    await commit(range ? period : end);
  }

  for (const boundary of ["0001-01-01", "9999-12-31"]) {
    for (const mode of ["date", "range"]) {
      const value = mode === "range" ? { start: boundary, end: boundary } : boundary;
      await open(mode, value);
      const cell = root.locator('[role="grid"] [role="button"]:focus');
      assert.equal(await cell.evaluate(el => el.parentElement.cellIndex), boundary === "0001-01-01" ? 1 : 5);
      assert.equal(parseInt(await cell.innerText(), 10), Number(boundary.slice(-2)));
      await press("Enter");
      if (mode === "range") await press("Enter");
      await commit(value);
    }
  }

  await open("date", "2024-02-29");
  await press("ArrowRight");
  assert(await focused(day([2024, 2, 1])));
  await press("Escape");
  assert(await focused(opener));
  assert.deepEqual(await calls(), []);
  await press("Enter");
  assert(await focused(day([2024, 1, 29])));
  await next.click();
  assert(await day([2024, 2, 1]).isVisible());
  await previous.click();
  await day([2024, 1, 29]).focus();
  await press("PageDown");
  assert(await focused(day([2024, 2, 29])));
  await press("PageUp");
  await day([2024, 1, 29]).tap();
  await commit("2024-02-29");
  await open("date", "2024-12-31");
  await press("ArrowRight");
  await commit("2024-12-31");
  await open("date", "2024-12-31");
  await press("ArrowRight");
  await press("Space");
  await commit("2025-01-01");

  for (const key of [false, true]) {
    await open("range", null, { min: "2024-03-08", max: "2024-03-12" });
    const pick = async n => {
      const cell = day([2024, 2, n]);
      if (key) {
        await cell.focus();
        await press("Enter");
      } else await cell.click();
    };
    for (const n of [7, 10, 13]) {
      const cell = day([2024, 2, n]);
      assert(await cell.isDisabled());
      if (extended) assert.equal(await cell.locator("strong").getAttribute("data-blocked"), "true");
    }
    await pick(9);
    assert(await apply.isDisabled());
    await pick(8);
    assert.match(await status.textContent(), /End date|종료일은/);
    await pick(12);
    assert.match(await status.textContent(), /unavailable|없는 값/);
    assert(await apply.isDisabled());
    await pick(9);
    await commit({ start: "2024-03-09", end: "2024-03-09" });
  }
  await open("range", null, { min: "2024-03-01", max: "2024-03-03" });
  await day([2024, 2, 1]).click();
  await day([2024, 2, 3]).click();
  assert.equal(await root.getByRole("button", { pressed: true }).count(), 3);
  await commit({ start: "2024-03-01", end: "2024-03-03" });

  for (const [year, month, pivot, iso] of [[2025, 2, 9, "2025-03-"], [2024, 10, 3, "2024-11-"]]) {
    const first = iso + String(pivot - 1).padStart(2, "0");
    const last = iso + String(pivot + 1).padStart(2, "0");
    await open("range", { start: first, end: last });
    await press("Enter");
    await press("ArrowRight");
    assert(await focused(day([year, month, pivot])));
    await press("ArrowRight");
    await press("Enter");
    await commit({ start: first, end: last });
  }
  for (const time of ["00:00", "02:30", "01:30", "23:59"]) {
    await open("time", "12:00");
    const input = root.locator("input");
    assert(await focused(input));
    await input.fill(time);
    await commit(time);
  }
  await open("time", null);
  const clock = root.locator("input[type=time]");
  assert(await apply.isEnabled());
  await press("1");
  assert(await clock.evaluate(el => el.validity.badInput));
  assert.equal(await clock.getAttribute("aria-invalid"), "true");
  assert.match(await status.textContent(), /valid value|유효한 값/);
  assert(await apply.isDisabled());
  await clear.click();
  assert(!await clock.evaluate(el => el.validity.badInput));
  assert.equal(await clock.getAttribute("aria-invalid"), "false");
  assert(await apply.isEnabled());
  await clock.focus();
  await press("1");
  assert(await apply.isDisabled());
  for (let field = 0; field < 3 && !await clock.inputValue(); field++) {
    await press("ArrowUp");
    if (!await clock.inputValue()) await press("ArrowRight");
  }
  const completed = await clock.inputValue();
  assert.match(completed, /^\d{2}:\d{2}$/);
  assert(await apply.isEnabled());
  assert.equal(await clock.getAttribute("aria-invalid"), "false");
  await commit(completed);

  await open("time", null);
  await press("1");
  assert(await apply.isDisabled());
  await clock.fill("12:34");
  assert.equal(await clock.getAttribute("aria-invalid"), "false");
  await commit("12:34");

  await open("time", "01:30");
  await clear.click();
  await apply.click();
  assert.deepEqual(await calls(), [null]);
  assert(await focused(opener));

  async function update(end) {
    await page.evaluate(args => window.host(...args), [end, locale, extended]);
  }
  await update("2024-02-29");
  const dates = root.getByRole("button", { name: /^Dates ·/ });
  await dates.click();
  const submit = action("Submit");
  const external = root.getByRole("textbox");
  await external.focus();
  await page.keyboard.type("abc");
  await update("2024-03-01");
  await page.keyboard.type("def");
  assert.equal(await external.inputValue(), "abcdef");
  assert.equal(await dates.getAttribute("aria-expanded"), "false");
  await dates.click();
  await update("2024-02-30");
  assert(await focused(dates));
  assert(await root.getByRole("alert").isVisible());
  await dates.click();
  assert(await apply.isDisabled());
  await root.getByRole("button", { name: /^Time ·/ }).click();
  assert(await focused(clock));
  await update("2024-02-29");
  assert(await focused(clock));
  assert.equal(await root.getByRole("alert").count(), 0);
  await clock.fill("11:30");
  assert(await apply.isDisabled());
  assert(await clock.evaluate(el => el.validity.rangeUnderflow && el.form === null));
  await submit.click();
  assert(await focused(submit));
  assert.equal(await root.locator("form").getAttribute("data-submitted"), "true");

  const cdp = await page.context().newCDPSession(page);
  async function resources() {
    const counts = [];
    for (const expression of ["window", "document"]) {
      const { result } = await cdp.send("Runtime.evaluate", { expression });
      const { listeners } = await cdp.send("DOMDebugger.getEventListeners", { objectId: result.objectId });
      counts.push(listeners.map(l => l.type).sort());
    }
    return [counts, await page.locator("style").count(), await page.locator("[data-live-announcer]").count()];
  }
  await page.evaluate(() => window.pair(true));
  await root.getByRole("button", { name: /^A ·/ }).click();
  await root.getByRole("button", { name: /^B ·/ }).click();
  await page.evaluate(() => window.pair(false));
  await press("ArrowRight");
  await press("Enter");
  assert.match(await status.textContent(), /29/);
  assert(await page.evaluate(() => document.activeElement.getAttribute("aria-label")?.includes("29")));
  await press("Escape");
  assert(await focused(opener));
  await page.evaluate(() => window.show(null));
  const before = await resources();
  for (let i = 0; i < 3; i++) {
    await open("date", start);
    await press("ArrowRight");
    await page.evaluate(() => window.show(null));
    await press("Enter");
    assert.deepEqual(await calls(), []);
    assert.equal(await root.locator("*").count(), 0);
  }
  await page.waitForFunction(() => !document.querySelector("[data-live-announcer]")?.textContent, null, { timeout: 9000 });
  assert.deepEqual(await resources(), before);
  assert.deepEqual(errors, []);
  console.log(timezoneId, locale, width, "OK", before[0].map(list => list.length), before.slice(1));
  await page.close();
}
try {
  for (const zone of ["Pacific/Apia", "America/New_York", "Asia/Seoul"]) {
    for (const locale of ["ko-KR", "en-US"]) {
      for (const extended of [false, true]) await exercise(zone, locale, extended);
    }
  }
} finally {
  await browser.close();
  server.close();
}
