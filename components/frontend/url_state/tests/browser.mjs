// Run from an isolated host with examples/, tsconfig.json and a single import mode.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { build } from "esbuild";
import { chromium } from "playwright-core";

const bundle = await build({
  stdin: { resolveDir: process.cwd(), loader: "tsx", contents: `
    import { useLayoutEffect } from "react";
    import { numberCodec, useUrlState } from "@shared-components/url-state";
    import { flushSync } from "react-dom";
    import { createRoot } from "react-dom/client";
    import { Cards, verify as basic } from "./examples/basic";
    import { FilteredCards, verify as extended } from "./examples/extended";

    function router(initial) {
      let url = new URL(initial, location.href);
      const active = new Set();
      const pending = [];
      let stops = 0;
      return {
        read: () => url,
        write(next) { url = next; },
        subscribe(notify) {
          active.add(notify);
          pending.push(notify);
          return () => {
            stops++;
            active.delete(notify);
            if (window.failCleanup) throw Error("https://example.invalid/private");
          };
        },
        count: () => active.size,
        stops: () => stops,
        flush: () => pending.forEach(notify => notify()),
      };
    }
    const [a, b] = [router("?area=sea"), router("?saved=true")];
    window.routers = [a, b];
    function Policy({ max, fallback }) {
      const [value, set] = useUrlState("page", {
        ...numberCodec,
        validate(n) {
          if (n === 9) throw Error("private diagnostic");
          return n >= 1 && n <= max;
        },
      }, fallback);
      useLayoutEffect(() => { window.setter = set; });
      return <output>{value}</output>;
    }
    window.errors = [];
    const options = {
      onUncaughtError(error) { window.errors.push([error.name, error.message]); },
    };
    if (location.pathname === "/policy") {
      const root = createRoot(document.getElementById("root"), options);
      window.policy = (max, fallback) =>
        flushSync(() => root.render(<Policy max={max} fallback={fallback} />));
    } else if (location.pathname === "/basic" || location.pathname === "/extended") {
      await (location.pathname === "/basic" ? basic() : extended());
      window.verified = true;
    } else {
      const host = document.getElementById("root");
      const root = createRoot(host);
      window.show = mode => flushSync(() => root.render(
        mode === "off" ? null : mode === "basic" ? <Cards /> :
          <FilteredCards adapter={mode === "a" ? a : mode === "b" ? b : undefined} />
      ));
      window.show(location.pathname === "/pages" ? "basic" : "filters");
    }
  ` },
  write: false, jsx: "automatic", format: "esm", bundle: true,
  define: { "process.env.NODE_ENV": '"production"' },
});
const html = '<!doctype html><html lang="ko"><meta charset="utf-8"><link rel="icon" href="data:,">' +
  '<div id="root"></div><script type="module" src="/host.js"></script></html>';
const server = createServer((request, response) => {
  const script = request.url === "/host.js";
  response.setHeader("Content-Type", script ? "text/javascript" : "text/html");
  response.end(script ? bundle.outputFiles[0].contents : html);
});

async function exercise(browser, width, origin) {
  const page = await browser.newPage({ viewport: { width, height: 800 } });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  await page.addInitScript(() => {
    const listeners = new Set();
    const writes = [];
    for (const op of ["addEventListener", "removeEventListener"]) {
      const original = window[op].bind(window);
      window[op] = (name, callback, ...args) => {
        if (name === "popstate") {
          if (op === "addEventListener") listeners.add(callback);
          else listeners.delete(callback);
        }
        return original(name, callback, ...args);
      };
    }
    for (const op of ["pushState", "replaceState"]) {
      const original = history[op].bind(history);
      history[op] = (...args) => { writes.push(op); original(...args); };
    }
    window.stats = () => ({
      listeners: listeners.size, writes, length: history.length, state: history.state,
      routers: window.routers.map(router => router.count()),
    });
  });
  const stats = () => page.evaluate(() => window.stats());
  const status = page.getByRole("status");
  const button = name => page.getByRole("button", { name, exact: true });
  const press = key => page.keyboard.press(key);
  const show = mode => page.evaluate(mode => window.show(mode), mode);
  const focused = async name => assert(await button(name).evaluate(element =>
    element.matches(":focus-visible") && getComputedStyle(element).outlineStyle !== "none"));
  const fits = async () => assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  async function results(expected) {
    await status.filter({ hasText: "여행지 " + expected.length + "곳" }).waitFor();
    assert.deepEqual(await page.getByRole("heading", { level: 2 }).allTextContents(), expected);
  }

  await page.goto(origin + "/policy");
  for (const fallback of [0, 9]) {
    await page.evaluate(n => window.policy(5, n), fallback);
    assert.deepEqual(await page.evaluate(() => window.errors.splice(0)),
      [["TypeError", "Invalid query fallback"]]);
    assert.equal((await stats()).listeners, 0);
    assert.deepEqual((await stats()).writes, []);
  }
  const start = await stats();
  const delayed = await page.evaluate(() => {
    window.policy(5, 1);
    const set = window.setter;
    window.policy(2, 2);
    return [set(5, "push"), set(1)];
  });
  assert.deepEqual(delayed, [false, true]);
  assert.equal(new URL(page.url()).search, "?page=1");
  assert.equal((await stats()).length, start.length);
  assert.deepEqual((await stats()).writes, ["replaceState"]);
  assert.deepEqual(await page.evaluate(() => window.errors), []);

  for (const example of ["basic", "extended"]) {
    await page.goto(origin + "/" + example);
    await page.waitForFunction(() => window.verified);
    assert.equal(await status.textContent(), example === "basic" ? "2 / 2" : "여행지 1곳");
  }
  await page.goto(origin + "/pages");
  assert.match(await page.locator("body").ariaSnapshot(), /button "다음 페이지"/);
  await press("Tab");
  await focused("다음 페이지");
  await press("Enter");
  await focused("이전 페이지");
  assert.deepEqual(await page.getByRole("listitem").allTextContents(), ["여수", "전주"]);
  await button("이전 페이지").click();
  assert.deepEqual(await page.getByRole("listitem").allTextContents(), ["경주", "강릉"]);
  assert.equal(new URL(page.url()).search, "");
  await fits();

  const all = ["경주", "강릉", "여수", "전주"];
  const external = "?src=nav&src=&src=one%20two#cards";
  await page.goto(origin + "/cards" + external);
  await results(all);
  await fits();
  const tree = await page.locator("body").ariaSnapshot();
  assert.match(tree, /group "여행 필터"/);
  assert.match(tree, /region "여행지"/);
  assert.match(tree, /status/);
  assert.equal(await page.locator("#root > main").count(), 1);
  const left = await page.getByRole("article").evaluateAll(items =>
    items.map(item => item.getBoundingClientRect().left));
  assert.equal(left[0] === left[1], width === 320);
  await press("Tab");
  await focused("바닷가");
  await press("Enter");
  await focused("바닷가");
  await results(["강릉", "여수"]);
  await press("Tab");
  await focused("찜한 곳");
  await press("Space");
  await focused("찜한 곳");
  await results(["강릉"]);
  assert.match(await page.locator("body").ariaSnapshot(), /button "찜한 곳" \[pressed\]/);
  await button("바닷가").click();
  await button("찜한 곳").click();
  await results(all);

  const state = { scroll: 42, nested: ["route"] };
  await page.evaluate(state => history.replaceState(state, ""), state);
  const before = await stats();
  assert.equal(before.listeners, 1);
  // Synchronous clicks in one JS task, with no yield between widgets.
  await page.evaluate(() => {
    const [first, second] = document.querySelectorAll("button");
    first.click();
    second.click();
  });
  await results(["강릉"]);
  const shared = page.url();
  const url = new URL(shared);
  assert.equal(url.pathname, "/cards");
  assert.equal(url.hash, "#cards");
  assert.deepEqual([...url.searchParams], [
    ["src", "nav"], ["src", ""], ["src", "one two"], ["area", "sea"], ["saved", "true"],
  ]);
  const after = await stats();
  assert.equal(after.length, before.length + 1);
  assert.deepEqual(after.state, state);
  assert.deepEqual(after.writes.slice(before.writes.length), ["pushState", "replaceState"]);
  const copy = await browser.newPage({ viewport: { width, height: 800 } });
  await copy.goto(shared);
  assert.equal(await copy.getByRole("status").textContent(), "여행지 1곳");
  assert.equal(await copy.getByRole("heading", { level: 2 }).textContent(), "강릉");
  await copy.close();

  await page.reload();
  await results(["강릉"]);
  await page.goBack();
  await results(all);
  assert.deepEqual((await stats()).state, state);
  await page.goForward();
  await results(["강릉"]);
  assert.equal(page.url(), shared);
  assert.deepEqual(await stats(), { ...after, writes: [] });

  for (let i = 0; i < 3; i++) {
    await show("off");
    assert.equal((await stats()).listeners, 0);
    await show("filters");
    await results(["강릉"]);
    assert.equal((await stats()).listeners, 1);
  }
  for (const fail of [false, true]) {
    if (fail) {
      await page.reload();
      await results(["강릉"]);
      await page.evaluate(() => { window.failCleanup = true; });
    }
    await show("a");
    assert.deepEqual((await stats()).routers, [1, 0]);
    assert.equal((await stats()).listeners, 0);
    await results(["강릉", "여수"]);
    await button("찜한 곳").click();
    await results(["강릉"]);
    await show("b");
    assert.deepEqual((await stats()).routers, [0, 1]);
    await page.evaluate(() => window.routers[0].flush());
    await results(["강릉", "전주"]);
    await button("바닷가").click();
    await results(["강릉"]);
    await show("off");
    assert.deepEqual(await page.evaluate(() => window.routers.map(r => r.stops())), [1, 1]);
    assert.deepEqual((await stats()).routers, [0, 0]);
    assert.deepEqual((await stats()).writes, []);
    assert.equal(page.url(), shared);
  }
  assert.deepEqual(errors, []);
  await page.close();
  console.log(width, "px: basic, extended, copy/reload/back/forward, +1 history, 3 remounts, valid/invalid defaults, delayed setter, normal/throwing teardown, 0 listeners");
}

await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
try {
  const origin = "http://127.0.0.1:" + server.address().port;
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    console.log("Chromium", browser.version());
    for (const width of [320, 1280]) await exercise(browser, width, origin);
  } finally {
    await browser.close();
  }
} finally {
  server.close();
}
