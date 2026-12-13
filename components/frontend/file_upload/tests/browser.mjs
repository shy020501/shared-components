// Run from the isolated example host described in README.md.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright-core";

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
const hash = body => createHash("sha256").update(body).digest("hex");
const files = new Map([
  ["/", ["text/html", '<!doctype html><meta charset=utf-8><link rel=icon href="data:,"><link rel=stylesheet href="/transport.css"><div id=root></div><script type=module src="/transport.js"></script>']],
  ["/transport.js", ["text/javascript", readFileSync("dist/transport.js")]],
  ["/transport.css", ["text/css", readFileSync("dist/transport.css")]],
]);
const pending = new Map();
const received = [];
let peak = 0;
let connections = 0;
const server = createServer(async (req, res) => {
  const path = req.url.split("?")[0];
  if (files.has(path)) {
    const [type, body] = files.get(path);
    return res.writeHead(200, { "Content-Type": type }).end(body);
  }
  if (req.method !== "POST" || path !== "/upload" || req.headers["x-fixture"] !== "allowed") {
    return res.writeHead(403).end();
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 4096) return res.writeHead(413).end();
    chunks.push(chunk);
  }
  const body = Buffer.concat(chunks);
  const type = req.headers["content-type"];
  const valid = (type === "text/plain" && /^[a-z]+$/.test(body.toString())) ||
    (type === "image/png" && body.equals(png));
  if (!valid) return res.writeHead(415).end();
  const digest = hash(body);
  received.push({ digest, size, attempt: req.headers["x-attempt"] });
  pending.set(digest, res);
  peak = Math.max(peak, pending.size);
  connections = Math.max(connections, new Set([...pending.values()].map(r => r.socket)).size);
  res.once("close", () => {
    if (pending.get(digest) === res) pending.delete(digest);
  });
});

async function until(condition) {
  const deadline = Date.now() + 10000;
  while (!condition()) {
    assert(Date.now() < deadline, "server timeout");
    await delay(10);
  }
}

async function finish(body, status = 200) {
  const key = hash(body);
  await until(() => pending.has(key));
  pending.get(key).writeHead(status).end(status === 200 ? key : "denied");
  await until(() => !pending.has(key));
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}/`;
const errors = [];

async function retainedSignal() {
  const page = await browser.newPage();
  page.setDefaultTimeout(10000);
  page.on("pageerror", error => errors.push(error.message));
  const cdp = await page.context().newCDPSession(page);
  await page.goto(base + "?signal");
  await page.waitForFunction(() => typeof window.add === "function");
  await page.evaluate(() => {
    const files = ["live", "queued"].map(name => new File([name], name));
    window.refs.push(...files.map(file => new WeakRef(file)));
    window.add(files);
  });
  await page.getByText("uploading,queued", { exact: true }).waitFor();
  await page.evaluate(() => window.display(true));
  await page.waitForFunction(() => window.signal.aborted);
  await page.evaluate(() => {
    window.closeQueue();
    const file = new File(["stale"], "stale");
    window.refs.push(new WeakRef(file));
    window.add([file]);
  });
  for (const stage of ["unsettled", "settled"]) {
    if (stage === "settled") await page.evaluate(() => {
      window.report(90);
      window.resolve("late");
    });
    await cdp.send("HeapProfiler.collectGarbage");
    const state = await page.evaluate(() => ({
      files: window.refs.map(ref => ref.deref()?.name ?? null),
      starts: window.outside, events: window.events, rejected: window.rejected,
      reason: window.signal.reason.name,
    }));
    assert.deepEqual(state, {
      files: [null, null, null], starts: ["start"], events: [], rejected: [], reason: "AbortError",
    }, stage);
    console.log(stage, state);
  }
  await page.close();
}

async function exercise(cards, width) {
  const page = await browser.newPage({ viewport: { width, height: 720 } });
  page.setDefaultTimeout(10000);
  page.on("pageerror", error => errors.push(error.message));
  // Subscribe before navigation so repeated Enter presses never race enabling
  // native file-chooser interception on the browser connection.
  let chooserCount = 0;
  const countChooser = () => { chooserCount++; };
  page.on("filechooser", countChooser);
  const cdp = await page.context().newCDPSession(page);
  const input = page.getByLabel("파일 선택", { exact: true });
  const button = name => page.getByRole("button", { name, exact: true });
  const focused = el => el.evaluate(node => node === document.activeElement);
  const keyboard = key => page.keyboard.press(key);
  const events = count => page.waitForFunction(n => window.events.length === n, count);
  const read = () => page.evaluate(() => [window.events, window.rejected, window.counts]);
  const noOuter = async () => assert.deepEqual(await page.evaluate(() => window.outside), []);
  const go = async multi => {
    await page.goto(base + "?" + (cards ? "cards&" : "") + (multi ? "multi" : ""));
    await input.waitFor();
    assert.equal(await input.evaluate(el => el.multiple), multi);
    await keyboard("Tab");
    assert(await focused(input));
    assert(await input.evaluate(el => el.matches(":focus-visible") && getComputedStyle(el).outlineStyle !== "none"));
  };
  const choose = async (...names) => {
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), keyboard("Enter")]);
    await chooser.setFiles(names.map(([name, data]) => ({
      name, mimeType: "text/plain", buffer: Buffer.from(data),
    })));
    assert.equal(await input.inputValue(), "");
  };
  const drop = (...entries) => input.evaluate((node, entries) => {
    const dt = new DataTransfer();
    for (const [name, data, type = "text/plain", lastModified = 1] of entries) {
      dt.items.add(new File([typeof data === "string" ? data : new Uint8Array(data)], name, { type, lastModified }));
    }
    for (const event of ["dragover", "drop"]) {
      if (node.dispatchEvent(new DragEvent(event, { dataTransfer: dt, bubbles: true, cancelable: true }))) {
        throw Error("drop not handled");
      }
    }
  }, entries);

  received.length = connections = peak = 0;
  await go(true);
  const a = "alpha";
  const b = "b".repeat(4096);
  const long = "b".repeat(160) + ".txt";
  await choose(["a.txt", a], [long, b]);
  await until(() => pending.size === 2);
  await drop(["too.txt", b + "b"], ["wrong", "q", "audio/mpeg"], ["blocked.txt", "q"],
    ["pic.png", [...png], "image/png"], ["extra.txt", "x"]);
  await page.getByRole("alert").getByText(/파일 개수 초과/).waitFor();
  assert.equal(await page.getByRole("status").filter({ hasText: "진행률 미상" }).count(), 2);
  assert.equal(await page.getByRole("status").filter({ hasText: "대기 중" }).count(), 1);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  const ax = (await cdp.send("Accessibility.getFullAXTree")).nodes.filter(n => !n.ignored);
  for (const name of ["파일 선택", "취소 a.txt", "제거 pic.png"]) {
    assert(ax.some(n => n.role.value === "button" && n.name.value === name), name);
  }
  assert(ax.some(n => n.role.value === "status" && n.properties.some(p => p.name === "live" && p.value.value === "polite")));
  assert(ax.some(n => n.role.value === "alert"));
  const description = ax.find(n => n.role.value === "button" && n.name.value === "파일 선택").description.value;
  for (const part of ["3개", "4096 B", "text/plain,image/png"]) assert(description.includes(part));
  if (!cards) {
    assert.equal(ax.filter(n => n.role.value === "progressbar").length, 2);
    await page.locator(".fixture").evaluate(el => el.style.setProperty("--sc-upload-accent", "#aa1122"));
    assert.equal(await input.evaluate(el => getComputedStyle(el).outlineColor), "rgb(170, 17, 34)");
    assert.equal(await page.getByText("1차", { exact: true }).count(), 3);
  }
  const url = cards ? await page.locator("img").evaluate(async img => { await img.decode(); return img.src; }) : null;
  await finish(b);
  await events(1);
  await finish(png);
  await events(2);
  await finish(a);
  await events(3);
  assert.equal(peak, 2);
  assert.equal(connections, 2);
  assert.deepEqual(received.map(r => r.size).sort((x,y) => x-y), [5, png.length, 4096]);
  const [results, rejected, counts] = await read();
  assert.deepEqual(rejected, ["size", "type", "policy", "count"]);
  assert.deepEqual(results.map(e => e.value), [b, png, a].map(hash));
  assert.equal(new Set(results.map(e => e.id)).size, 3);
  assert.equal(counts.listeners, 0);
  assert.equal(await page.getByRole("status").filter({ hasText: "완료" }).count(), 3);
  await button("제거 pic.png").click();
  assert(await focused(input));
  if (cards) await page.waitForFunction(async url => {
    try { await fetch(url); return false; } catch { return true; }
  }, url);

  await noOuter();
  const alert = page.getByRole("alert");
  await drop(["collision.txt", "x"]);
  await alert.getByText(/파일 검사/).waitFor();
  const changed = await alert.evaluateHandle(el => {
    const log = { mutations: 0 };
    const observer = new MutationObserver(() => log.mutations++);
    observer.observe(el, { subtree: true, childList: true, characterData: true });
    return { log, observer };
  });
  await drop(["collision.txt", "x"]);
  assert(await changed.evaluate(({ log, observer }) => {
    observer.disconnect();
    return log.mutations > 0;
  }));
  await changed.dispose();
  await drop(["markup.txt", "x"]);
  await alert.getByText(/markup.txt/).waitFor();
  assert(!(await alert.textContent()).includes("private"));
  assert.equal(await alert.locator("i").count(), 0);
  assert.deepEqual((await read())[1].slice(-3), ["count", "count", "<i>private</i>"]);
  await button("제거 a.txt").click();
  await drop(["same.txt", "x"], ["same.txt", "y", "text/plain", 2]);
  await until(() => pending.size === 2);
  for (const id of [4, 5]) {
    const label = "same.txt (파일 " + id + ")";
    await button("취소 " + label).waitFor();
    await button("제거 " + label).waitFor();
    assert((await page.locator("#root").innerText()).includes(label));
  }
  await finish("y");
  await finish("x");
  await events(5);
  await noOuter();
  await go(false);
  await choose(["one.txt", "one"]);
  await until(() => pending.size === 1);
  await drop(["blocked.txt", "x"], ["extra.txt", "y"]);
  assert.deepEqual((await read())[1], ["policy", "count"]);
  await drop(["two.txt", "two"]);
  await events(1);
  assert.equal((await read())[0][0].reason, "replace");
  await until(() => pending.has(hash("two")) && pending.size === 1);
  await drop(["two.txt", "two"]);
  assert.deepEqual((await read())[1], ["policy", "count", "duplicate"]);
  await keyboard("Tab");
  assert(await focused(button("취소 two.txt")));
  await keyboard("Space");
  await events(2);
  await until(() => pending.size === 0);
  assert(await focused(button("재시도 two.txt")));
  await keyboard("Enter");
  await finish("two", 503);
  await events(3);
  assert(await focused(button("재시도 two.txt")));
  await keyboard("Space");
  await finish("two");
  await events(4);
  assert(await focused(input));
  const [history] = await read();
  assert.deepEqual(history.map(e => e.status), ["cancelled", "cancelled", "failed", "success"]);
  assert.deepEqual(history.map(e => e.attempt), [1, 1, 2, 3]);
  assert.equal(history[3].value, hash("two"));
  assert.deepEqual(received.slice(-3).map(r => r.attempt), ["1", "2", "3"]);
  await choose(["last.txt", "last"]);
  await until(() => pending.size === 1);
  await noOuter();
  await page.evaluate(() => window.closeQueue());
  await until(() => pending.size === 0);
  await page.waitForFunction(() => window.counts.listeners === 0);
  const [final, , cleanup] = await read();
  assert.equal(final.length, 4);
  assert.deepEqual(cleanup, { listeners: 0, aborts: 3 });
  await cdp.send("HeapProfiler.collectGarbage");
  assert.equal(await page.evaluate(() => window.refs.filter(ref => ref.deref()).length), 0);
  // Suspense can remove layout effects without unmounting the queue.
  await page.goto(base + "?suspend" + (cards ? "&cards" : ""));
  await input.waitFor();
  const toggle = async hidden => {
    await page.evaluate(hidden => window.display(hidden), hidden);
    await input.waitFor({ state: hidden ? "hidden" : "visible" });
  };
  await drop(["a.txt", "a"]);
  await until(() => pending.size === 1);
  await toggle(true);
  await toggle(false);
  await page.getByRole("status").filter({ hasText: "42%" }).waitFor();
  assert.deepEqual((await read())[2], { listeners: 1, aborts: 0 });
  await drop(["b.txt", "bb"]);
  await page.getByRole("status").filter({ hasText: "대기 중" }).waitFor();
  assert.deepEqual((await read())[0].map(e => e.reason), ["replace"]);
  assert.equal(pending.size, 1);
  await finish("a");
  await until(() => pending.has(hash("bb")));
  await toggle(true);
  await finish("bb");
  await page.waitForFunction(() => window.counts.listeners === 0);
  assert.equal((await read())[0].length, 1);
  await toggle(false);
  await events(2);
  await page.getByRole("status").filter({ hasText: "완료" }).waitFor();
  assert.equal((await read())[0][1].value, hash("bb"));
  await drop(["c.txt", "ccc"]);
  await until(() => pending.size === 1);
  await toggle(true);
  await page.evaluate(() => window.closeQueue());
  await finish("ccc");
  await page.waitForFunction(() => window.counts.listeners === 0);
  assert.equal((await read())[0].length, 2);
  assert.equal((await read())[2].aborts, 2);
  await noOuter();
  await cdp.send("HeapProfiler.collectGarbage");
  assert.equal(await page.evaluate(() => window.refs.filter(ref => ref.deref()).length), 0);
  await page.goto(base + "?retained");
  await drop(["old.txt", "old"]);
  await finish("old");
  await events(1);
  await page.evaluate(() => window.closeQueue());
  assert(await page.evaluate(() => typeof window.lastChange === "function"));
  await cdp.send("HeapProfiler.collectGarbage");
  assert.equal(await page.evaluate(() => window.refs.filter(ref => ref.deref()).length), 0);
  page.off("filechooser", countChooser);
  assert.equal(chooserCount, 3);
  console.log({ cards, width, peak, connections, chooserCount, hashes: results.map(e => e.value), rejected, cleanup });
  await page.close();
}

try {
  console.log("Chrome", browser.version());
  for (const [data, permission, expected] of [
    ["a", "denied", 403], ["x".repeat(4097), "allowed", 413], ["!", "allowed", 415],
  ]) {
    const response = await fetch(base + "upload", { method: "POST", body: data,
      headers: { "X-Fixture": permission, "Content-Type": "text/plain" } });
    assert.equal(response.status, expected);
  }
  const smoke = await browser.newPage();
  await smoke.goto(base + "?smoke");
  await smoke.waitForFunction(() => document.title === "Passed", undefined, { timeout: 10000 });
  await smoke.close();
  await retainedSignal();
  for (const width of [320, 1100]) {
    for (const cards of [false, true]) await exercise(cards, width);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  server.close();
  server.closeAllConnections();
}
