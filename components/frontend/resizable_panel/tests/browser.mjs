import assert from "node:assert/strict";
import { createServer } from "node:http";
import { basename } from "node:path";
import { build } from "esbuild";
import { chromium } from "playwright-core";

const { outputFiles } = await build({
  stdin: {
    loader: "tsx", resolveDir: process.cwd(), contents: `
      import { Component, useState } from "react";
      import { createRoot } from "react-dom/client";
      import { flushSync } from "react-dom";
      import { ResizablePanel } from "@shared-components/resizable-panel";
      import { Basic, verify as basic } from "./examples/basic";
      import { Extended, verify as extended } from "./examples/extended";
      const mode = location.search.slice(1);
      if (mode === "basic" || mode === "extended") {
        window.result = mode === "basic" ? basic() : extended();
      } else {
        const root = createRoot(document.querySelector("#root"), {
          onCaughtError(error) {
            if (!(error instanceof RangeError && error.message.includes("32 collapsible panels"))) console.error(error);
          },
        });
        class HostBoundary extends Component {
          state = { error: null };
          static getDerivedStateFromError(error) { return { error }; }
          render() { return this.state.error ? <output>{this.state.error.toString()}</output> : this.props.children; }
        }
        window.groupLimit = ({ count, reset, open, neighbors }) => {
          const panels = [{ id: "prefix", label: "Prefix", content: 0 }, { id: "main", label: "Main", content: 0 }];
          let seed = 567891;
          const sizes = { prefix: 0, main: 100 };
          for (let i = 0; i < count; i++) {
            seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
            const min = count === 96 ? 0.75 : count === 44 ? 2 + 2 ** (i-count) : 1.75 + 0.5 * (seed >>> 0) / 2 ** 32;
            panels.push({ id: String(i), label: String(i), content: i, min, max: min, collapsible: true });
            sizes[i] = open ? min : 0;
            sizes.main -= sizes[i];
          }
          if (neighbors) {
            for (let i = 0; i < 64; i++) {
              const id = "extra" + i, min = [0, undefined, 0.125][i % 3];
              panels.push({ id, label: id, content: i, min, collapsible: i % 3 !== 2 });
              sizes[id] = min ?? 0;
              sizes.main -= sizes[id];
            }
          }
          if (reset) sequence++;
          window.slots = 0;
          const start = performance.now();
          flushSync(() => root.render(<HostBoundary key={sequence}>
            {Array.from({ length: neighbors ? 2 : 1 }, (_, i) => <ResizablePanel key={i} panels={panels} sizes={sizes}
              renderHandle={() => { window.slots++; return null; }} onSizesChange={log} />)}
          </HostBoundary>));
          return performance.now() - start;
        };
        const log = next => window.events.push(next);
        window.events = [];
        let sequence = 0;
        function Trio({ vertical, c, fixed, start, controlled, limits }) {
          const initial = { a: start[0], b: start[1], c: start[2] };
          const [sizes, setSizes] = useState(initial);
          window.restore = () => flushSync(() => setSizes(initial));
          return <ResizablePanel orientation={vertical ? "vertical" : "horizontal"}
            panels={limits ? limits.map((props, i) => ({
              id: "abc"[i], label: "ABC"[i], content: "ABC"[i], ...props,
            })) : [{ id: "a", label: "A", content: "A" },
              { id: "b", label: "B", content: "B", min: fixed ? 30 : 0, max: fixed ? 30 : 100 },
              { id: "c", label: "C", content: "C", min: c, collapsible: true }]}
            initialSizes={initial} sizes={controlled ? sizes : undefined}
            onSizesChange={next => { log(next); if (controlled) setSizes(next); }}
            renderHandle={vertical ? ({beforeId}) => beforeId : undefined} />;
        }
        window.trio = props => {
          window.events = [];
          document.querySelector("#root").dir = props.controlled ? "rtl" : "ltr";
          flushSync(() => root.render(<Trio key={++sequence} {...props} />));
        };
        window.large = ({ weights, widths, vertical, sizes, leading, mixed }) => {
          const panels = [...(leading ? [{ id: "prefix", label: "Prefix", content: "Prefix" }] : []),
            { id: "main", label: "Main", content: "Main" },
            ...weights.map((size, i) => ({ id: String(i), label: String(i), content: i,
              collapsible: true, min: size, max: size + (widths?.[i] ?? 0) + (i === mixed ? 2 ** -36 : 0) }))];
          const t = performance.now();
          flushSync(() => root.render(<ResizablePanel panels={panels} sizes={sizes}
            orientation={vertical ? "vertical" : "horizontal"} onSizesChange={log}
            renderHandle={vertical ? ({ beforeId }) => beforeId : undefined} />));
          return performance.now() - t;
        };
        window.fixture = ({ a, vertical, triple, rtl, custom, fixed, limit }) => {
          document.querySelector("#root").dir = rtl ? "rtl" : "ltr";
          const panels = [
            { id: "a", label: "A", collapsible: true, content: <input aria-label="A" />,
              min: fixed ? a : 0, max: fixed ? a : 100 },
            { id: "b", label: "B", max: limit, content: <div style={{ width: 900, height: 900 }}>B</div> },
          ];
          if (triple) panels.push({ id: "c", label: "C", content: "C" });
          flushSync(() => root.render(<>
            <button>outside</button>
            <ResizablePanel panels={panels} orientation={vertical ? "vertical" : "horizontal"}
              sizes={triple ? undefined : { a, b: 100 - a }} onSizesChange={log}
              renderHandle={custom ? ({beforeId, afterId, sizes}) =>
                beforeId + "/" + afterId + " " + sizes[beforeId] : undefined} />
          </>));
        };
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
        if (/^(click|pointer|lostpointer|contextmenu|dblclick|blur|pagehide|keydown)/.test(type)) {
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
  window.MutationObserver = class extends MutationObserver {
    observe(...args) {
      if (args[0].classList?.contains("sc-panel-handle")) observers.add(this);
      return super.observe(...args);
    }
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
  await page.evaluate(() => {
    window.ordinaryInput = [];
    for (const type of ["pointermove", "pointerup", "keydown"]) {
      let start;
      addEventListener(type, () => { start = performance.now(); }, true);
      addEventListener(type, () => window.ordinaryInput.push(performance.now() - start));
    }
  });
  const baseline = await resources();
  await show(1);
  await settle();
  const mounted = await resources();
  assert(mounted.listeners.length > baseline.listeners.length && mounted.observers >= 3);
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
  const immediately = await page.evaluate(() => {
    const button = document.createElement("button");
    document.body.append(button);
    let clicks = 0;
    button.onclick = () => clicks++;
    window.show(0);
    const snapshot = window.resources();
    button.click();
    button.remove();
    return { snapshot, clicks };
  });
  assert.equal(immediately.clicks, 1);
  assert.deepEqual(immediately.snapshot, { ...baseline, sheets: [0] });
  await settle();
  const cleared = { ...baseline, sheets: [0] };
  assert.deepEqual(await resources(), cleared);
  await page.mouse.up();
  assert.equal((await events()).length, 10);
  for (let i = 0; i < 3; i++) {
    await show(2);
    const two = await resources();
    assert.deepEqual(two.listeners, [...mounted.listeners, "pointerdown", "blur", "pagehide"].sort());
    await drag();
    await show(1);
    assert.deepEqual((await resources()).listeners, mounted.listeners);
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
  const maxInputMs = await page.evaluate(() => Math.max(...window.ordinaryInput));
  assert(Number.isFinite(maxInputMs) && maxInputMs < 200);
  console.log({ width, mode, start, mouse, final, maxInputMs, count: changes.length,
    listeners: [mounted.listeners.length - baseline.listeners.length,
      cleared.listeners.length - baseline.listeners.length],
    observers: [mounted.observers, cleared.observers], sheets: cleared.sheets });
}

// Host-driven changes, layout boundaries and pointer sequences that cross renders.
async function edges(page) {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto(url + "edges");
  const cdp = await page.context().newCDPSession(page);
  const handle = page.getByRole("separator").first();
  const count = () => page.evaluate(() => window.events.length);
  const settle = () => page.evaluate(() => new Promise(resolve =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))));
  const render = async options => {
    await page.evaluate(props => window.fixture(props), options);
    await settle();
  };
  const touch = (type, ...touchPoints) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
  const center = async locator => {
    const rect = await locator.boundingBox();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  };
  const checkValue = async expected => {
    assert.equal(Number(await handle.getAttribute("aria-valuenow")), expected);
    assert.equal(await handle.getAttribute("aria-valuetext"), expected + "%");
    const ax = (await cdp.send("Accessibility.getFullAXTree")).nodes.find(node =>
      node.role.value === "separator" && node.name.value === "A 크기");
    assert(Math.abs(ax.value.value - expected) < 0.00001);
  };
  for (const action of ["roundtrip", "Tab", "Shift", "touchCancel", "touchEnd"]) {
    await render({ a: 30 });
    const start = await center(handle);
    const finger = action.startsWith("touch");
    const end = { x: start.x + 35, y: start.y };
    const before = await count();
    if (finger) {
      await touch("touchStart", start);
      await touch("touchMove", end);
    } else {
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      await page.mouse.move(end.x, end.y, { steps: 3 });
    }
    await settle();
    assert.equal((await page.evaluate(() => window.resources())).captures, 1);
    assert.equal(await handle.getAttribute("data-preview"), "");
    await render({ a: 45 });
    await checkValue(45);
    assert.equal((await page.evaluate(() => window.resources())).captures, 0);
    assert.equal(await handle.getAttribute("data-preview"), null);
    if (finger || action === "roundtrip") await render({ a: 30 });
    else await page.keyboard.press(action);
    if (finger) await touch(action);
    else await page.mouse.up();
    await settle();
    const confirmed = finger || action === "roundtrip" ? 30 : 45;
    await checkValue(confirmed);
    assert.equal(await count(), before);
    const point = await center(handle);
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    await page.mouse.move(point.x + 28, point.y, { steps: 2 });
    await page.mouse.up();
    await settle();
    assert.equal(await count(), before + 1);
    assert.equal(await page.evaluate(() => window.events.at(-1).a), confirmed + 10);
    await checkValue(confirmed);
    await handle.focus();
    await page.keyboard.press("ArrowRight");
    assert.equal(await count(), before + 2);
    assert.equal(await page.evaluate(() => window.events.at(-1).a), confirmed + 5);
  }

  for (const action of ["blur", "pagehide", "limits", "orientation"]) {
    await render({ a: 30 });
    const point = await center(handle);
    const before = await count();
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    await page.mouse.move(point.x + 30, point.y);
    assert.equal(await handle.getAttribute("data-preview"), "");
    if (action === "limits") await render({ a: 30, limit: 80 });
    else if (action === "orientation") await render({ a: 30, vertical: true });
    else await page.evaluate(type => window.dispatchEvent(new Event(type)), action);
    assert.equal((await page.evaluate(() => window.resources())).captures, 0);
    assert.equal(await handle.getAttribute("data-preview"), null);
    await page.mouse.up();
    assert.equal(await count(), before);
  }

  for (const custom of [false, true]) {
    await render({ triple: true, custom });
    await checkValue(33.334);
    await render({ a: 30, rtl: true, custom });
    await checkValue(30);
    assert(await handle.evaluate(el => {
      const pane = document.getElementById(el.getAttribute("aria-controls"));
      return pane.getAttribute("aria-label") === "A" &&
        pane.getBoundingClientRect().x < el.getBoundingClientRect().x &&
        getComputedStyle(pane.querySelector("input")).direction === "rtl";
    }));
    if (custom) assert.equal(await handle.textContent(), "a/b 30");
    await handle.press("ArrowRight");
    assert.deepEqual(await page.evaluate(() => window.events.at(-1)), { a: 35, b: 65 });
    await handle.press("Enter");
    assert.deepEqual(await page.evaluate(() => window.events.at(-1)), { a: 0, b: 100 });
  }

  for (const vertical of [false, true]) {
    const input = page.getByRole("textbox", { name: "A" });
    const outside = page.getByRole("button", { name: "outside" });
    await render({ a: 30, vertical });
    await input.focus();
    await render({ a: 0, vertical });
    assert(await page.getByRole("button", { name: "A 펼치기" }).evaluate(el => el === document.activeElement));
    await render({ a: 30, vertical });
    await outside.focus();
    await render({ a: 0, vertical });
    assert(await outside.evaluate(el => el === document.activeElement));
    for (const fixed of [true, false]) {
      await render({ a: 0.0004, fixed, vertical });
      await checkValue(0);
      assert.equal(await input.count(), 0);
      const expand = page.getByRole("button", { name: "A 펼치기" });
      await expand.focus();
      await page.keyboard.press("Tab");
      assert(await handle.evaluate(el => el === document.activeElement));
    }
    await render({ a: 0.001, vertical });
    await checkValue(0.001);
    assert.equal(await input.count(), 0);
    await render({ a: 1, vertical });
    assert(await input.isVisible());

    await render({ a: 30, vertical });
    const body = page.getByRole("region", { name: "B" });
    const point = await center(body);
    const scroll = () => body.evaluate((el, vertical) => {
      const scroller = el.firstElementChild;
      return vertical ? scroller.scrollTop : scroller.scrollLeft;
    }, vertical);
    const before = await count();
    assert.equal(await scroll(), 0);
    await touch("touchStart", point);
    for (const distance of [15, 35, 50]) {
      await touch("touchMove", { x: point.x - (vertical ? 0 : distance),
        y: point.y - (vertical ? distance : 0) });
    }
    await touch("touchEnd");
    await settle();
    const offset = await scroll();
    assert(offset > 0, "touch did not scroll the content");
    assert.equal(await count(), before);
    console.log("content scroll", vertical ? "vertical" : "horizontal", offset);
  }

  const setHeight = async value => {
    await page.evaluate(height => {
      document.querySelector(".sc-resizable").style.height = height + "px";
    }, value);
    await settle();
  };
  await render({ a: 30, vertical: true, limit: 80 });
  await setHeight(72);
  const length = () => handle.evaluate(el => el.parentElement.clientHeight);
  const available = await length();
  assert(available > 24);
  await setHeight(50);
  assert.equal(await handle.getAttribute("aria-disabled"), "true");
  await setHeight(72);
  assert.equal(await length(), available);
  assert.equal(await handle.getAttribute("aria-disabled"), null);
  await page.getByRole("button", { name: "A 접기" }).click();
  await settle();
  assert.match(await page.getByRole("status").textContent(), /제한/);
  assert.equal(await length(), available);
  const before = await count();
  await handle.press("ArrowDown");
  assert.equal(await count(), before + 1);
  assert.deepEqual(await page.evaluate(() => window.events.at(-1)), { a: 35, b: 65 });
  console.log("replacement, RTL, thirds, hidden focus, 72/50/72 passed");
  // A panel-level resize can borrow from the wrong side of a separator.
  // Compare both physical boundaries, the preview, and the complete host map.
  await page.setViewportSize({ width: 516, height: 800 });
  const separators = page.getByRole("separator");
  const positions = vertical => separators.evaluateAll((nodes, axis) =>
    nodes.map(el => el.getBoundingClientRect()[axis]), vertical ? "y" : "x");
  for (const vertical of [false, true]) {
    const forward = vertical ? "ArrowDown" : "ArrowRight";
    const backward = vertical ? "ArrowUp" : "ArrowLeft";
    for (const [c, fixed, start, expected, key, distance] of [
      [30, false, [40,30,30], [40,60,0], "End", 0.31],
      [20, false, [50,30,20], [50,50,0], forward, 0.145],
      [20, false, [50,50,0], [50,30,20], backward, -0.145],
      [20, false, [50,30,20], [50,0,50], "Home", -0.31],
      [25, false, [45,30,25], [45,55,0], "End", 0.25],
      [25, false, [45,55,0], [45,30,25], backward, -0.25],
      [25, false, [45,30,25], [45,25,30], backward, -0.05],
      [0, true, [40,30,30], [70,30,0], "End", 0.31],
    ]) {
      const controlled = c === 25;
      await page.setViewportSize({ width: controlled ? 464 : 516, height: 800 });
      const pivot = fixed ? 0 : 1;
      const target = separators.nth(pivot);
      for (const method of ["mouse", "touch", "key"]) {
        await page.evaluate(props => window.trio(props), { vertical, c, fixed, start, controlled });
        if (controlled && vertical) {
          await page.locator(".sc-resizable").evaluate(el => {
            const toolbar = el.querySelector(".sc-panel-actions").getBoundingClientRect().height;
            el.style.height = (400 + 48 + toolbar) + "px";
          });
        }
        await settle();
        const before = await positions(vertical);
        const available = await target.evaluate((el, axis) =>
          el.parentElement.getBoundingClientRect()[axis] - 48, vertical ? "height" : "width");
        if (controlled) assert.equal(available, 400);
        const delta = available * (expected[pivot] - start[pivot]) / 100;
        const edge = delta > 0 ? "aria-valuemax" : "aria-valuemin";
        assert.equal(Number(await target.getAttribute("aria-valuenow")), start[pivot]);
        if (key === "Home" || key === "End") {
          assert.equal(Number(await target.getAttribute(edge)), expected[pivot]);
        }
        if (method === "key") {
          await target.press(key);
        } else {
          const from = await center(target);
          const to = { ...from };
          to[vertical ? "y" : "x"] += available * distance;
          if (method === "mouse") {
            await page.mouse.move(from.x, from.y);
            await page.mouse.down();
            if (controlled && Math.abs(distance) === 0.25) {
              const small = { ...from };
              small[vertical ? "y" : "x"] += Math.sign(distance) * 20;
              await page.mouse.move(small.x, small.y);
              await settle();
              assert.equal(await target.evaluate(el => el.style.getPropertyValue("--sc-drag-offset")), "0px");
              assert.equal(await count(), 0);
            }
            await page.mouse.move(to.x, to.y, { steps: 3 });
          } else {
            await touch("touchStart", from);
            await touch("touchMove", to);
          }
          await settle();
          const preview = await target.evaluate(el => parseFloat(el.style.getPropertyValue("--sc-drag-offset")));
          assert(Math.abs(preview - delta) < 1, JSON.stringify({ method, vertical, start, preview, delta }));
          assert.equal(await count(), 0);
          if (method === "mouse") await page.mouse.up();
          else await touch("touchEnd");
        }
        await settle();
        assert.deepEqual(await page.evaluate(() => window.events),
          [{ a: expected[0], b: expected[1], c: expected[2] }], JSON.stringify({ method, vertical, start }));
        const after = await positions(vertical);
        for (let i = 0; i < 2; i++) {
          const shift = available * (start[2] - expected[2]) / 100;
          assert(Math.abs(after[i] - before[i] - (i === 0 && !fixed ? 0 : shift)) < 1);
          assert.equal(await separators.nth(i).getAttribute("aria-valuenow"), String(expected[i]));
          assert.equal(await separators.nth(i).getAttribute("aria-valuetext"), expected[i] + "%");
        }
        assert.equal((await page.evaluate(() => window.resources())).captures, 0);
        if (controlled) {
          await page.evaluate(() => window.restore());
          await settle();
          assert.deepEqual(await positions(vertical), before);
          assert.equal(await count(), 1);
          assert.equal(await target.getAttribute("aria-valuenow"), String(start[pivot]));
        }
      }
    }
  }
  console.log("two separator positions, snap preview, host maps and RTL restore: 48 cases passed");

  // The nearest pane cannot always take the full change. Reserve the space
  // required to reach a valid interval of the remaining collapsible panes.
  await page.setViewportSize({ width: 464, height: 800 });
  const cases = [
    { start: [60,40,0], limits: [{ min: 30, collapsible: true }, { max: 55 },
      { min: 25, max: 30, collapsible: true }], home: [30,45,25], end: 100,
      drag: [[15,45], [20,40], [21,39], [30,30]] },
    { start: [60,0,40], limits: [{ min: 40, collapsible: true },
      { min: 30, collapsible: true }, {}], home: [0,60,40], end: 100,
      drag: [[5,55], [10,50], [17,43]], drop: [43,0,57] },
    { start: [50,0,50], limits: [{ min: 40, collapsible: true },
      { min: 20, max: 30, collapsible: true }, { min: 40, max: 65 }],
      home: [40,0,60], end: 60, drag: [[5,45], [10,40], [35,40]] },
    { start: [80,20,0], limits: [{ min: 15, max: 80, collapsible: true },
      { max: 70 }, { min: 20, max: 25, collapsible: true }], home: [15,65,20], end: 80,
      drag: [[50,30], [59,21], [60,20], [70,15]] },
  ];
  for (const vertical of [false, true]) {
    for (const { start, limits, home, end, drag, drop = home } of cases) {
      for (const action of ["Home", "End", "step", "mouse", "touch"]) {
        await page.evaluate(props => window.trio(props), { vertical, limits, start, controlled: true });
        if (vertical) {
          await page.locator(".sc-resizable").evaluate(el => {
            el.style.height = (448 + el.firstElementChild.getBoundingClientRect().height) + "px";
          });
        }
        await settle();
        const [before] = await positions(vertical);
        await checkValue(start[0]);
        const ax = (await cdp.send("Accessibility.getFullAXTree")).nodes.find(node =>
          node.role.value === "separator" && node.name.value === "A 크기");
        const properties = Object.fromEntries(ax.properties.map(p => [p.name, p.value.value]));
        assert.equal(properties.valuemin, home[0]);
        assert.equal(properties.valuemax, end);
        assert.equal(await handle.getAttribute("aria-valuemin"), String(home[0]));
        assert.equal(await handle.getAttribute("aria-valuemax"), String(end));
        let expected;
        if (action === "Home" || action === "End" || action === "step") {
          expected = action === "Home" ? home[0] : action === "End" ? end : start[0] - 5;
          await handle.press(action === "step" ? (vertical ? "ArrowUp" : "ArrowLeft") : action);
        } else {
          expected = drop[0];
          const from = await center(handle);
          if (action === "mouse") {
            await page.mouse.move(from.x, from.y);
            await page.mouse.down();
          } else await touch("touchStart", from);
          for (const [distance, value] of drag) {
            const to = { ...from };
            to[vertical ? "y" : "x"] -= 4 * distance;
            if (action === "mouse") await page.mouse.move(to.x, to.y);
            else await touch("touchMove", to);
            await settle();
            const preview = await handle.evaluate(el => parseFloat(el.style.getPropertyValue("--sc-drag-offset")));
            assert(Math.abs(preview - (value - start[0]) * 4) < 1,
              JSON.stringify({ action, vertical, start, distance, value, preview }));
            assert.equal(await count(), 0);
          }
          if (action === "mouse") await page.mouse.up();
          else await touch("touchEnd");
        }
        await settle();
        await checkValue(expected);
        const events = await page.evaluate(() => window.events);
        assert.equal(events.length, expected === start[0] ? 0 : 1);
        if (events.length) {
          const { a, b, c } = events[0];
          assert.equal(a, expected);
          assert.equal(a + b + c, 100);
          if (action === "Home") assert.deepEqual([a,b,c], home);
          if (action === "mouse" || action === "touch") assert.deepEqual([a,b,c], drop);
        }
        const [after] = await positions(vertical);
        assert(Math.abs(after - before - 4 * (expected - start[0])) < 1);
        assert.equal((await page.evaluate(() => window.resources())).captures, 0);
        await page.evaluate(() => window.restore());
        await settle();
        await checkValue(start[0]);
        assert.equal(await count(), events.length);
      }
    }
  }
  console.log("overlapping collapse constraints, continuous previews and AX limits: 40 cases passed");
}

// A controlled main pane followed by closed fixed-size panes. Each distinct
// subset is legal. Measure the whole mount/update and synchronous DOM input.
async function largeLayout(page) {
  await page.setViewportSize({ width: 1280, height: 1280 });
  const cdp = await page.context().newCDPSession(page);
  const heap = async () => (await cdp.send("Runtime.getHeapUsage")).usedSize;
  const retained = async () => { await cdp.send("HeapProfiler.collectGarbage"); return heap(); };
  for (const [name, weights] of [
    ["equal", Array(20).fill(1.5)],
    ["distinct", Array.from({ length: 22 }, (_, i) => 1 + 2 ** i / 2 ** 24)],
    ["descending", Array.from({ length: 20 }, (_, i) => 1.5 + 2 ** (-i - 2))],
    ["ascending", Array.from({ length: 21 }, (_, i) => 2 + 2 ** (i - 21))],
    ["irregular", Array.from({ length: 22 }, (_, i) => 1 + ((i + 7) ** 7 % 1048573) / 1048576)],
  ]) {
    for (const vertical of [false, true]) {
      await page.goto(url + "large");
      await page.evaluate(() => {
        document.body.style.setProperty("--sc-panel-height", "1100px");
        window.inputMs = [];
        for (const type of ["pointermove", "pointerup", "keydown"]) {
          let start;
          addEventListener(type, () => { start = performance.now(); }, true);
          addEventListener(type, () => window.inputMs.push(performance.now() - start));
        }
      });
      const baseline = await retained();
      const closed = Object.fromEntries(weights.map((_, i) => [i, 0]));
      closed.main = 100;
      const render = sizes => page.evaluate(props => window.large(props), { weights, vertical, sizes });
      const mountMs = await render(closed);
      const handle = page.getByRole("separator").first();
      assert.equal(await page.getByRole("separator").count(), weights.length);
      const min = 100 - weights.reduce((sum, x) => sum + x, 0);
      assert.equal(Number(await handle.getAttribute("aria-valuemin")), Number(min.toFixed(3)));
      let sampledHeap = await heap();
      const ax = (await cdp.send("Accessibility.getFullAXTree")).nodes.find(
        node => node.role.value === "separator" && node.name.value === "Main 크기");
      const axRange = Object.fromEntries(ax.properties.map(p => [p.name, p.value.value]));
      assert(Math.abs(axRange.valuemin - Number(min.toFixed(3))) < 0.00001);
      assert.equal(axRange.valuemax, 100);
      assert.equal(ax.value.value, 100);
      const liveHeap = await retained();
      const replaceMs = [];
      for (const key of ["Home", "End", vertical ? "ArrowUp" : "ArrowLeft"]) {
        const before = await page.evaluate(() => window.events.length);
        await handle.press(key);
        const events = await page.evaluate(() => window.events);
        assert.equal(events.length, before + 1);
        const next = events.at(-1);
        assert(Math.abs(Object.values(next).reduce((s, n) => s + n, 0) - 100) < 1e-8);
        assert(weights.every((w, i) => next[i] === 0 || next[i] === w));
        if (key === "Home") assert.equal(next.main, min);
        else if (key === "End") assert.equal(next.main, 100);
        else if (name === "distinct") assert.equal(next.main, 95 - 31 / 2 ** 24);
        else assert(next.main < 100);
        replaceMs.push(await render(next));
        const shown = Number(await handle.getAttribute("aria-valuenow"));
        assert(Math.abs(shown - next.main) <= weights.length * 0.001);
        assert(await handle.evaluate(el => el === document.activeElement));
        sampledHeap = Math.max(sampledHeap, await heap());
        assert.equal(await page.evaluate(() => window.events.length), events.length);
      }
      replaceMs.push(await render(closed));
      const rect = await handle.boundingBox();
      const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
      const available = await page.getByRole("region", { name: "Main" }).evaluate((el, v) =>
        el.getBoundingClientRect()[v ? "height" : "width"], vertical);
      await page.mouse.move(x, y);
      await page.mouse.down();
      let offset = 0;
      for (const fraction of [0.03, 0.06, 0.09, 0.12]) {
        const pixels = Math.round(available * fraction);
        await page.mouse.move(vertical ? x : x - pixels, vertical ? y - pixels : y);
        const preview = await handle.evaluate(el => parseFloat(el.style.getPropertyValue("--sc-drag-offset")));
        assert(preview < offset);
        offset = preview;
        sampledHeap = Math.max(sampledHeap, await heap());
      }
      assert.equal(await page.evaluate(() => window.events.length), 3);
      await page.mouse.up();
      const next = await page.evaluate(() => window.events.at(-1));
      assert.equal(await page.evaluate(() => window.events.length), 4);
      assert(Math.abs((next.main - 100) * available / 100 - offset) < 1);
      replaceMs.push(await render(next), await render(closed));
      assert.equal(await page.evaluate(() => window.events.length), 4);
      const swapped = await retained();
      await page.evaluate(() => window.show(0));
      const cleared = await retained();
      assert(liveHeap - baseline < 32 * 1024 ** 2 && swapped - baseline < 32 * 1024 ** 2);
      assert(cleared - baseline < 8 * 1024 ** 2);
      console.log("large", JSON.stringify({ name, vertical, mountMs, maxReplaceMs: Math.max(...replaceMs),
        maxInputMs: await page.evaluate(() => Math.max(...window.inputMs)), baseline, liveHeap,
        sampledHeap, swapped, cleared }));
    }
  }
  await cdp.detach();
}

async function longDrag(page) {
  await page.setViewportSize({ width: 1600, height: 1600 });
  const cdp = await page.context().newCDPSession(page);
  const cases = [
    [20, "binary", false], [32, "equal", false], [32, "binary", false],
    [31, "irregular", true], [32, "binary", true], [32, "irregular", true],
    [32, "mixed", true],
  ];
  for (const width of [2 ** -38, 2 ** -36, 2 ** -26]) {
    cases.push([32, "binary", true, width, 32], [32, "irregular", true, width, 32]);
  }
  cases.push([32, "blocks", false, 0.001, 22], [32, "blocks", false, 0.001, 21],
    [32, "blocks", false, 0.005, 22]);
  for (const [n, kind, leading, width = 0, spanCount = 0] of cases) {
    let seed = 567891;
    const weights = Array.from({ length: n }, (_, i) => {
      seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
      if (kind === "equal") return 2;
      if (kind === "blocks") return i < 22 ? 2 : 2 + 0.001 * 2 ** (i - 22);
      return kind === "irregular" ? 1.75 + 0.5 * (seed >>> 0) / 2 ** 32 : 2 + 2 ** (i - n);
    });
    const mixed = kind === "mixed" ? 4 : undefined;
    const widths = weights.map((_, i) => i < spanCount ? width : 0);
    const closed = Object.fromEntries(weights.map((_, i) => [i, 0]));
    closed.main = leading ? 40.125 : 100;
    if (leading) closed.prefix = 59.875;
    const alternate = { ...closed, 0: weights[0], main: closed.main - weights[0] };
    for (const vertical of [false, true]) {
      await page.goto(url + "long");
      const axis = vertical ? "height" : "width";
      // Leave exactly 400px of panel space after all 24px separators.
      await page.addStyleTag({ content: ".sc-resizable {height: 1500px} .sc-panel-group {" +
        axis + ":" + (400 + 24 * (n + Number(leading))) + "px !important}" });
      const render = (sizes, m = mixed) => page.evaluate(props => window.large(props),
        { weights, widths, vertical, leading, mixed: m, sizes });
      const base = await cdp.send("Runtime.getHeapUsage");
      const mountMs = await render(closed);
      const handle = page.getByRole("separator", { name: "Main 크기" });
      const samples = [];
      await handle.evaluate(el => {
        window.writes = 0;
        window.times = {};
        const set = el.style.setProperty.bind(el.style);
        el.style.setProperty = (name, ...args) => {
          if (name === "--sc-drag-offset") window.writes++;
          return set(name, ...args);
        };
        for (const type of ["pointermove", "pointerup", "pointercancel", "keydown"]) {
          let start;
          addEventListener(type, () => { start = performance.now(); }, true);
          addEventListener(type, () => {
            (window.times[type] ??= []).push(performance.now() - start);
          });
        }
      });
      const value = () => handle.evaluate(el => Number(el.getAttribute("aria-valuenow")));
      const ax = (await cdp.send("Accessibility.getFullAXTree")).nodes.find(
        node => node.role.value === "separator" && node.name.value === "Main 크기");
      const bounds = Object.fromEntries(ax.properties.map(p => [p.name, p.value.value]));
      assert(Math.abs(bounds.valuemin - Number(await handle.getAttribute("aria-valuemin"))) < 1e-5);
      assert(Math.abs(bounds.valuemax - Number(await handle.getAttribute("aria-valuemax"))) < 1e-5);
      await handle.press("Home");
      const home = await page.evaluate(() => window.events.at(-1));
      assert(Math.abs(home.main - bounds.valuemin) <= 0.00051);
      if (leading) assert.equal(home.prefix, closed.prefix);
      samples.push(await render(home));
      await handle.press("End");
      const end = await page.evaluate(() => window.events.at(-1));
      assert(Math.abs(end.main - bounds.valuemax) <= 0.00051);
      if (leading) assert.equal(end.prefix, closed.prefix);
      samples.push(await render(closed));
      assert.equal(await page.evaluate(() => window.events.length), 2);
      await page.evaluate(() => { window.events.length = 0; });
      const box = await handle.boundingBox();
      const x = box.x + box.width / 2, y = box.y + box.height / 2;
      const point = d => ({ x: x - (vertical ? 0 : d), y: y - (vertical ? d : 0) });
      const move = async d => { const p = point(d); await page.mouse.move(p.x, p.y); };
      const touch = (type, d) => cdp.send("Input.dispatchTouchEvent", {
        type, touchPoints: d === undefined ? [] : [point(d)],
      });
      const preview = () => handle.evaluate(el => parseFloat(el.style.getPropertyValue("--sc-drag-offset")));
      const events = () => page.evaluate(() => window.events);
      const frame = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(true))));
      for (const mode of ["mouse", "touchCancel"]) {
        if (mode === "mouse") { await move(0); await page.mouse.down(); }
        else await touch("touchStart", 0);
        const previous = await events();
        let offset = 0;
        for (const d of [20, 135]) {
          if (mode === "mouse") await move(d);
          else await touch("touchMove", d);
          await frame();
          const nextOffset = await preview();
          assert(nextOffset < offset);
          offset = nextOffset;
          assert.deepEqual(await events(), previous);
        }
        const writes = await page.evaluate(() => window.writes);
        if (mode === "mouse") await page.mouse.up();
        else await touch("touchCancel");
        assert.equal(await page.evaluate(() => window.writes), writes);
        const after = await events();
        assert.equal(after.length, previous.length + 1);
        const next = after.at(-1);
        if (leading) assert.equal(next.prefix, closed.prefix);
        assert(Math.abs(4 * (next.main - closed.main) - offset) < 0.01);
        assert(Math.abs(Object.values(next).reduce((a,b) => a+b, 0) - 100) <= 1e-8);
        weights.forEach((w, i) => assert(next[i] === 0 ||
          (next[i] >= w && next[i] <= w + widths[i] + (i === mixed ? 2 ** -36 : 0))));
        if (n === 32 && kind === "binary") assert.equal(next.main, closed.main - (34 + (2 ** 17 - 1) / 2 ** 32));
        if (kind === "blocks" && width === 0.001 && spanCount === 22) assert.equal(next.main, 66);
        if (!width && n === 32 && kind === "irregular") assert.equal(next.main, 6.375000000931323);
        samples.push(await render(next), await render(closed));
        assert(Math.abs(await value() - closed.main) < 0.001);
      }
      // Same coordinates in a replaced gesture cannot commit an old map.
      await move(0); await page.mouse.down(); await move(135);
      samples.push(await render(alternate, mixed === undefined ? 0 : -1));
      await page.mouse.up();
      assert.equal((await events()).length, 2);
      assert.equal(await handle.getAttribute("data-preview"), null);
      samples.push(await render(closed));
      await move(0); await page.mouse.down(); await move(135);
      assert(Number.isFinite(await preview()));
      await cdp.send("HeapProfiler.collectGarbage");
      const live = await cdp.send("Runtime.getHeapUsage");
      await page.evaluate(() => window.show(0));
      await page.mouse.up();
      await frame();
      assert.equal((await events()).length, 2);
      assert.equal((await page.evaluate(() => window.resources())).captures, 0);
      await cdp.send("HeapProfiler.collectGarbage");
      const cleared = await cdp.send("Runtime.getHeapUsage");
      // React can retain the current and previous constraint sets. Account
      // for both shared indexes plus host buffers, and check their release.
      assert(live.backingStorageSize - base.backingStorageSize < (width || mixed !== undefined ? 9 : 5) * 2 ** 20);
      assert(cleared.backingStorageSize - base.backingStorageSize < 2 ** 20);
      const times = await page.evaluate(() => Object.fromEntries(Object.entries(window.times)
        .map(([type, values]) => [type, Math.max(...values)])));
      // Detect the prior multi-hundred-millisecond stalls on the serialized
      // test host; document actual measurements separately from this ceiling.
      assert(Math.max(mountMs, ...samples, ...Object.values(times)) < 200);
      console.log("long", JSON.stringify({ n, kind, width, spanCount, vertical, leading, mountMs,
        replaceMs: Math.max(...samples), ...times, liveBacking: live.backingStorageSize,
        clearedBacking: cleared.backingStorageSize, baseBacking: base.backingStorageSize }));
    }
  }
  await cdp.detach();
}

// Measure while the host still holds the prior size map. An extra render can
// otherwise hide a stale index retained by a mount-lifetime observer.
async function constraintReplacements(page) {
  await page.setViewportSize({ width: 1600, height: 900 });
  const cdp = await page.context().newCDPSession(page);
  async function backingBytes() {
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    await cdp.send("HeapProfiler.collectGarbage");
    return (await cdp.send("Runtime.getHeapUsage")).backingStorageSize;
  }
  for (const kind of ["fixed", "mixed", "narrow"]) {
    await page.goto(url + "generations");
    await page.addStyleTag({ content: ".sc-panel-group {width:1192px !important}" });
    const baseline = await backingBytes();
    const closed = { prefix: 59.875, main: 40.125, ...Object.fromEntries(Array.from({ length: 32 }, (_, i) => [i, 0])) };
    const widths = Array.from({ length: 32 }, (_, i) => kind === "narrow" ? 2 ** -38 : kind === "mixed" && i === 4 ? 2 ** -36 : 0);
    const handle = page.getByRole("separator", { name: "Main 크기" });
    let first = 0, pending = 0, restored = 0;
    for (let revision = 1; revision <= 12; revision++) {
      const weights = widths.map((_, i) => 2 + 2 ** (i - 32) + (i === 1 ? revision * 2 ** -41 : 0));
      const render = sizes => page.evaluate(props => window.large(props), { weights, widths, sizes, leading: true });
      await render(closed);
      if (revision > 1) assert(await handle.evaluate(el => el === document.activeElement));
      const box = await handle.boundingBox(), x = box.x + box.width / 2, y = box.y + box.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x - 135, y);
      await page.mouse.up();
      const bytes = await backingBytes() - baseline;
      if (revision === 1) first = bytes;
      pending = Math.max(pending, bytes);
      assert(bytes < (kind === "fixed" ? 5 : 9) * 2 ** 20, kind + " pending: " + bytes);
      assert(bytes < 2 * first + 2 ** 20, kind + " retained three indexes: " + bytes);
      const { length, next } = await page.evaluate(() => ({ length: window.events.length, next: window.events.at(-1) }));
      assert.equal(length, revision);
      assert.equal(next.prefix, closed.prefix);
      assert(next.main < closed.main);
      await render(next);
      await render(closed);
      const settled = await backingBytes() - baseline;
      restored = Math.max(restored, settled);
      assert(settled < first + 2 ** 20, kind + " obsolete index after restore: " + settled);
      assert.equal(await page.evaluate(() => window.events.length), revision);
    }
    await page.evaluate(() => window.show(0));
    const cleared = await backingBytes() - baseline;
    assert(cleared < 2 ** 20);
    assert.equal((await page.evaluate(() => window.resources())).captures, 0);
    console.log("generations", JSON.stringify({ kind, first, pending, restored, cleared }));
  }
  await cdp.detach();
}

async function groupLimits(page) {
  await page.goto(url + "limits");
  const render = (count, reset, open) => page.evaluate(props => window.groupLimit(props), { count, reset, open });
  const resources = () => page.evaluate(() => window.resources());
  const baseline = await resources();
  const elapsed = [];
  for (const count of [33, 34, 40, 44, 96]) {
    for (const replace of [false, true]) {
      if (replace) {
        await render(32, true, false);
        assert.equal(await page.getByRole("separator").count(), 33);
      }
      elapsed.push(await render(count, !replace, replace));
      assert.equal(await page.locator("output").innerText(),
        "RangeError: At most 32 collapsible panels with min > 0 are supported per group");
      assert.equal(await page.getByRole("separator").count(), 0);
      assert.deepEqual(await page.evaluate(() => [window.slots, window.events.length]), [0, 0]);
      const after = await resources();
      for (const field of ["listeners", "observers", "captures"]) assert.deepEqual(after[field], baseline[field]);
    }
  }
  await render(32, true, true);
  const main = page.getByRole("separator", { name: "Main 크기" });
  await main.press("End");
  assert.equal(await page.evaluate(() => window.events.at(-1).main), 100);
  assert(Math.max(...elapsed) < 200);
  await page.evaluate(() => window.groupLimit({ count: 32, reset: true, neighbors: true }));
  assert.equal(await page.getByRole("separator").count(), 194);
  console.log("group limits", JSON.stringify({ cases: elapsed.length, maxRejectMs: Math.max(...elapsed) }));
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
    let timer;
    try {
      await Promise.race([
        (async () => {
          await page.goto(url + mode);
          await page.evaluate(async () => {
            if (!window.result) throw Error("Missing verify()");
            await window.result;
          });
          assert(await page.getByRole("separator").count());
        })(),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(Error(mode + " verify() timed out (10s)")), 10000);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }
  for (const width of [320, 1280]) {
    for (const vertical of [false, true]) await exercise(page, width, vertical);
  }
  await edges(page);
  await largeLayout(page);
  await longDrag(page);
  await constraintReplacements(page);
  await groupLimits(page);
  assert.deepEqual(errors, []);
  console.log("Chrome", browser.version(), "passed");
} finally {
  await browser?.close();
  server.close();
}
