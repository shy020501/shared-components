import assert from "node:assert/strict";
import { createServer } from "node:http";
import { basename } from "node:path";
import { build } from "esbuild";
import { chromium } from "playwright-core";

const { outputFiles } = await build({
  stdin: {
    loader: "tsx", resolveDir: process.cwd(), contents: `
      import { createRoot } from "react-dom/client";
      import { flushSync } from "react-dom";
      import { ResizablePanel } from "@shared-components/resizable-panel";
      import { Basic, verify as basic } from "./examples/basic";
      import { Extended, verify as extended } from "./examples/extended";
      const mode = location.search.slice(1);
      if (mode === "basic" || mode === "extended") {
        window.result = mode === "basic" ? basic() : extended();
      } else {
        const root = createRoot(document.querySelector("#root"));
        const log = next => window.events.push(next);
        window.events = [];
        window.control = a => flushSync(() => root.render(
          <ResizablePanel sizes={{ a, b: 100 - a }} onSizesChange={log}
            panels={[{ id: "a", label: "A", content: <p style={{ width: 900 }}>A</p>, collapsible: true },
              { id: "b", label: "B", content: "B" }]} />
        ));
        window.show = count => flushSync(() => root.render(
          Array.from({ length: count }, (_, i) => mode === "vertical"
            ? <Extended key={i} onChange={log} /> : <Basic key={i} onSizesChange={log} />)
        ));
        window.show(0);
      }`,
  },
  jsx: "automatic", bundle: true, format: "esm", write: false, outdir: "dist",
  define: { "process.env.NODE_ENV": '"production"' },
});
const files = new Map(outputFiles.map(file => [basename(file.path), file.contents]));
const server = createServer((req, res) => {
  const name = req.url.split("?")[0].slice(1);
  if (!name) return res.end(`<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,">
    <link rel="stylesheet" href="stdin.css"><div id="root"></div>
    <script type="module" src="stdin.js"></script>`);
  if (!files.has(name)) return res.writeHead(404).end();
  res.setHeader("Content-Type", name.endsWith(".js") ? "text/javascript" : "text/css");
  res.end(files.get(name));
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const url = "http://127.0.0.1:" + server.address().port + "/?";

function observeResources() {
  const listeners = [];
  const observers = new Set();
  const captures = new Map();
  const host = new CSSStyleSheet();
  host.insertRule("body {cursor: crosshair}");
  document.adoptedStyleSheets = [host];
  for (const target of [document, window]) {
    for (const method of ["addEventListener", "removeEventListener"]) {
      const original = target[method];
      target[method] = function (type, fn, options) {
        if (/^(pointer|lostpointer|contextmenu|dblclick|blur|pagehide|keydown)/.test(type)) {
          const capture = !!(typeof options === "boolean" ? options : options?.capture);
          const index = listeners.findIndex(r => r.target === target && r.type === type &&
            r.fn === fn && r.capture === capture);
          if (method === "addEventListener" && index < 0) listeners.push({ target, type, fn, capture });
          if (method === "removeEventListener" && index >= 0) listeners.splice(index, 1);
        }
        return original.call(this, type, fn, options);
      };
    }
  }
  window.ResizeObserver = class extends ResizeObserver {
    observe(...args) { observers.add(this); return super.observe(...args); }
    disconnect() { observers.delete(this); return super.disconnect(); }
  };
  const capture = Element.prototype.setPointerCapture;
  Element.prototype.setPointerCapture = function (id) {
    captures.set(id, this);
    return capture.call(this, id);
  };
  window.resources = () => ({
    listeners: listeners.map(l => l.type).sort(),
    observers: observers.size,
    captures: Array.from(captures).filter(([id, el]) => el.hasPointerCapture(id)).length,
    focus: document.activeElement === document.body,
    cursor: getComputedStyle(document.body).cursor,
    host: document.adoptedStyleSheets[0] === host && host.cssRules.length === 1,
    sheets: document.adoptedStyleSheets.slice(1).map(s => s.cssRules.length),
  });
}

async function exercise(page, width, vertical) {
  const mode = vertical ? "vertical" : "horizontal";
  const cdp = await page.context().newCDPSession(page);
  const resources = () => page.evaluate(() => window.resources());
  const show = count => page.evaluate(n => window.show(n), count);
  const events = () => page.evaluate(() => window.events);
  const handle = page.getByRole("separator").first();
  const value = async () => Number(await handle.getAttribute("aria-valuenow"));
  const settle = () => page.evaluate(() => new Promise(done =>
    requestAnimationFrame(() => requestAnimationFrame(() => done(true)))));
  await page.setViewportSize({ width, height: 800 });
  await page.goto(url + mode);
  // Initialize Playwright’s own hit-target listeners before sampling the host.
  await page.locator("body").evaluate(el => el.isConnected);
  const baseline = await resources();
  await show(1);
  await settle();
  const mounted = await resources();
  assert(mounted.listeners.length > baseline.listeners.length && mounted.observers >= 2);
  assert(mounted.listeners.includes("pointercancel"));
  const name = vertical ? "개요" : "목록";
  const start = vertical ? 25 : 30;
  const forward = vertical ? "ArrowDown" : "ArrowRight";
  const backward = vertical ? "ArrowUp" : "ArrowLeft";
  const check = async expected => {
    await settle();
    const metrics = await handle.evaluate(el => {
      const axis = el.getAttribute("aria-orientation") === "vertical" ? "width" : "height";
      const size = node => node.getBoundingClientRect()[axis];
      const panes = Array.from(document.querySelectorAll('[role="region"]'));
      const controlled = document.getElementById(el.getAttribute("aria-controls"));
      const available = size(el.parentElement) - (panes.length - 1) * 24;
      return { name: el.getAttribute("aria-label"), orientation: el.getAttribute("aria-orientation"),
        min: Number(el.getAttribute("aria-valuemin")), max: Number(el.getAttribute("aria-valuemax")),
        current: Number(el.getAttribute("aria-valuenow")), text: el.getAttribute("aria-valuetext"),
        grip: el.textContent, color: getComputedStyle(el).backgroundColor,
        controlled: controlled === panes[0], sizes: panes.map(size), available };
    });
    assert.equal(metrics.name, name + " 크기");
    assert.equal(metrics.orientation, vertical ? "horizontal" : "vertical");
    assert.equal(metrics.controlled, true);
    assert.equal(metrics.current, expected);
    assert.equal(metrics.text, expected + "%");
    assert.equal(metrics.grip, vertical ? "개요 " + Math.round(expected) + "%" : "⋮");
    assert.equal(metrics.color, vertical ? "rgb(204, 251, 241)" : "rgb(226, 232, 240)");
    assert(Math.abs(metrics.sizes[0] - metrics.available * expected / 100) < 1, JSON.stringify(metrics));
    assert(Math.abs(metrics.sizes.reduce((a,b) => a+b) - metrics.available) < 1);
    assert(metrics.min <= expected && expected <= metrics.max);
    return metrics;
  };
  const initial = await check(start);
  assert.equal(initial.min, 0);
  assert.equal(initial.max, vertical ? 60 : 70);
  const ax = (await cdp.send("Accessibility.getFullAXTree")).nodes
    .find(node => node.role.value === "separator" && node.name.value === name + " 크기");
  assert.equal(ax?.value.value, start);
  const properties = Object.fromEntries(ax.properties.map(p => [p.name, p.value.value]));
  assert.equal(properties.valuemin, initial.min);
  assert.equal(properties.valuemax, initial.max);
  assert.equal(properties.orientation, initial.orientation);
  assert(properties.controls);
  await page.setViewportSize({ width: width === 320 ? 1280 : 320, height: 680 });
  await check(start);
  await page.setViewportSize({ width, height: 800 });
  await check(start);
  assert.equal((await events()).length, 0);
  for (let i = 0; i < 8 && !await handle.evaluate(el => el === document.activeElement); i++) {
    await page.keyboard.press("Tab");
  }
  assert(await handle.evaluate(el => el === document.activeElement && getComputedStyle(el).outlineStyle === "solid"));
  await page.keyboard.press(forward);
  await check(start + 5);
  await page.keyboard.press(backward);
  await check(start);
  await page.keyboard.press("Home");
  await check(initial.min);
  await page.keyboard.press("Enter");
  await check(start);
  await page.keyboard.press("End");
  await check(initial.max);
  await page.keyboard.press("End");
  assert.equal((await events()).length, 5);
  const toggle = page.getByRole("button", { name: name + " 접기" });
  await toggle.click();
  await check(0);
  await page.keyboard.press("Space");
  await check(initial.max);

  async function point() {
    const rect = await handle.boundingBox();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  }
  async function drag() {
    const { x, y } = await point();
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - (vertical ? 0 : 30), y - (vertical ? 30 : 0), { steps: 4 });
    assert.equal((await resources()).captures, 1);
    assert.equal((await resources()).cursor, "crosshair");
  }
  await drag();
  await page.mouse.up();
  const mouse = await value();
  assert(mouse < initial.max);
  await check(mouse);
  const touch = (type, points = []) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points });
  for (const end of ["touchEnd", "touchCancel"]) {
    const { x, y } = await point();
    const before = await value();
    const count = (await events()).length;
    await touch("touchStart", [{ x, y }]);
    await touch("touchMove", [{ x: x - (vertical ? 0 : 20), y: y - (vertical ? 20 : 0) }]);
    await settle();
    await touch(end);
    await settle();
    const next = await value();
    assert(next < before);
    await check(next);
    assert.equal((await events()).length, count + 1);
    assert.equal((await resources()).captures, 0);
    await page.mouse.move(1, 1);
    await check(next);
  }
  const changes = await events();
  for (const change of changes) {
    assert(Math.abs(Object.values(change).reduce((a,b) => a+b) - 100) < 1e-8);
  }
  assert.equal(changes.length, 10);
  const final = await value();
  await page.evaluate(vertical => {
    const root = document.querySelector("#root");
    if (vertical) root.firstChild.lastChild.style.height = "70px";
    else root.style.width = "20px";
  }, vertical);
  await settle();
  assert.equal(await handle.getAttribute("aria-disabled"), "true");
  assert.match(await page.getByRole("status").textContent(), /공간/);
  await page.keyboard.press(forward);
  assert.equal((await events()).length, 10);
  await page.evaluate(() => {
    document.querySelector("#root").style.width = "";
    document.querySelector(".notes-split")?.style.removeProperty("height");
  });
  await check(final);
  await drag();
  await show(0);
  await settle();
  const cleared = { ...baseline, sheets: [0] };
  assert.deepEqual(await resources(), cleared);
  await page.mouse.up();
  assert.equal((await events()).length, 10);
  for (let i = 0; i < 3; i++) {
    await show(2);
    assert.deepEqual((await resources()).listeners, mounted.listeners);
    await drag();
    await show(1);
    await show(0);
    await page.mouse.up();
    await settle();
    assert.deepEqual(await resources(), cleared);
  }
  assert.equal((await events()).length, 10);
  if (!vertical) {
    // A host may ignore proposals or replace the confirmed map during a drag.
    await page.evaluate(() => window.control(30));
    await settle();
    assert(await page.evaluate(() => {
      const text = document.querySelector("p");
      let node = text.parentElement;
      while (node && getComputedStyle(node).overflowX !== "auto") node = node.parentElement;
      return node && node.scrollWidth > node.clientWidth && document.body.scrollWidth <= innerWidth;
    }));
    await drag();
    await page.evaluate(() => window.control(45));
    await page.mouse.up();
    await settle();
    assert.equal(await value(), 45);
    assert.equal((await events()).length, 10);
    await handle.focus();
    await page.keyboard.press("ArrowRight");
    await settle();
    assert.equal(await value(), 45);
    assert.deepEqual((await events())[10], { a: 50, b: 50 });
    await page.evaluate(() => window.control(50));
    await settle();
    assert.equal(await value(), 50);
    assert.equal((await events()).length, 11);
    await show(0);
    assert.deepEqual(await resources(), cleared);
  }
  console.log({ width, mode, start, mouse, final, count: changes.length,
    listeners: [mounted.listeners.length - baseline.listeners.length,
      cleared.listeners.length - baseline.listeners.length],
    observers: [mounted.observers, cleared.observers], sheets: cleared.sheets });
}

let browser;
try {
  browser = await chromium.launch({ executablePath: process.argv[2] });
  const page = await browser.newPage({ hasTouch: true });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", msg => { if (msg.type() === "error") errors.push(msg.text()); });
  await page.addInitScript(observeResources);
  for (const mode of ["basic", "extended"]) {
    await page.goto(url + mode);
    await page.evaluate(() => window.result);
    assert(await page.getByRole("separator").count());
  }
  for (const width of [320, 1280]) {
    for (const vertical of [false, true]) await exercise(page, width, vertical);
  }
  assert.deepEqual(errors, []);
  console.log("Chrome", browser.version(), "passed");
} finally {
  await browser?.close();
  server.close();
}
