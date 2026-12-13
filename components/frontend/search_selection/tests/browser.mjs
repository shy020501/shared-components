// Run from an isolated consumer with examples/, tsconfig.json and the selected import mode.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { gzipSync } from "node:zlib";
import { build } from "esbuild";
import { chromium } from "playwright-core";

async function bundle(contents, external = []) {
  const result = await build({
    stdin: { contents, resolveDir: process.cwd(), loader: "tsx" },
    format: "esm", bundle: true, write: false, minify: true, jsx: "automatic",
    outdir: "dist", entryNames: "main", external, metafile: true,
    define: { "process.env.NODE_ENV": '"production"' },
  });
  assert(Object.keys(result.metafile.inputs).every(name => !name.startsWith("../")));
  return result.outputFiles;
}

const sizes = await bundle('export * from "@shared-components/search-selection"', ["react", "react-dom"]);
for (const file of sizes) console.log(file.path.split(".").at(-1), gzipSync(file.contents).length, "gzip bytes");

const files = await bundle(`
  import { createRoot } from "react-dom/client";
  import { Extended } from "./examples/extended";
  import { verify } from "./examples/basic";
  const mode = location.search.slice(1).split("&")[0];
  const root = document.querySelector("#root");
  if (!mode) {
    await verify();
    document.title = "passed";
  } else {
    const app = createRoot(root);
    window.dispose = () => app.unmount();
    window.live = new Set();
    // Deliberately finish aborted fetches to stress stale success AND failure.
    async function search(query, signal) {
      window.live.add(signal);
      signal.addEventListener("abort", () => window.live.delete(signal), { once: true });
      const term = location.hash === "#edge" ? "many" : query;
      const response = await fetch("/teams?q=" + encodeURIComponent(term));
      const data = await response.json();
      root.dataset.finished = query;
      if (data.error) throw Error(data.error);
      return data;
    }
    app.render(<Extended mode={mode} search={search} />);
  }
`);
const pending = new Map();
function hold(query) {
  const { promise, resolve } = Promise.withResolvers();
  pending.set(query, resolve);
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      const timer = setTimeout(() => reject(Error("missing search request")), 10000);
      promise.then(() => clearTimeout(timer));
    }),
  ]);
}
const rows = [
  { id: "a", name: "기획" },
  { id: "b", name: "운영", archived: true },
  { id: "c", name: "개발" },
];
const server = createServer((req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname === "/teams") {
    const query = url.searchParams.get("q");
    res.setHeader("content-type", "application/json");
    const reply = data => res.end(JSON.stringify(data));
    if (pending.has(query)) pending.get(query)(reply);
    else if (query === "many") reply(Array.from({ length: 40 }, (_, i) => ({
      id: String(i), name: "Team " + i,
    })));
    else if (query === "disabled") reply([rows[1]]);
    else if (query === "empty") reply([]);
    else if (query === "error") reply({ error: "private" });
    else reply(rows);
  } else if (url.pathname === "/") {
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.end(`<!doctype html><link rel="icon" href="data:,"><link rel="stylesheet" href="/main.css">
      <style>.team-picker { --sc-selection-gap: 13px; --sc-selection-focus: rgb(20, 80, 140);
      --sc-selection-active: rgb(210, 230, 250); --sc-selection-ink: rgb(10, 20, 30); }</style>
      <div id="root"></div><script type="module" src="/main.js"></script>`);
  } else {
    const file = files.find(file => file.path.endsWith(url.pathname));
    if (!file) return res.writeHead(404).end();
    res.setHeader("content-type", url.pathname.endsWith(".css") ? "text/css" : "text/javascript");
    res.end(file.contents);
  }
});

async function checkEditing(page, input) {
  // Compare to the browser's native input instead of hardcoding OS-specific caret rules.
  const native = await page.evaluateHandle(() => {
    const control = document.createElement("input");
    document.body.prepend(control);
    return control;
  });
  async function ranges(control) {
    const result = [];
    if (control === native) await control.fill("Alpha");
    for (const key of ["Shift+ArrowDown", "Shift+ArrowUp", "Control+ArrowUp", "Control+ArrowDown"]) {
      await control.evaluate(el => el.setSelectionRange(2, 2));
      await control.press(key);
      result.push(await control.evaluate(el => [
        el.value, el.selectionStart, el.selectionEnd, el.getAttribute("aria-activedescendant"),
      ]));
    }
    return result;
  }
  const expected = await ranges(native);
  await native.evaluate(el => el.remove());
  await native.dispose();
  await input.fill("Alpha");
  await page.getByRole("option", { name: "기획" }).waitFor();
  assert.deepEqual(await ranges(input), expected);
}

async function visiblePair(input, name) {
  const actual = await input.evaluate(el => {
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    const edge = parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth);
    const list = document.getElementById(el.getAttribute("aria-controls"));
    const option = document.getElementById(el.getAttribute("aria-activedescendant"));
    const bounds = option.getBoundingClientRect();
    const top = list.getBoundingClientRect().top + list.clientTop;
    const panel = el.closest("main");
    const panelTop = panel ? panel.getBoundingClientRect().top + panel.clientTop : 0;
    const panelBottom = panel ? panelTop + panel.clientHeight : innerHeight;
    return {
      name: option.getAttribute("aria-label"),
      focused: el.matches(":focus-visible") && style.outlineStyle !== "none",
      inputVisible: rect.top - edge >= Math.max(0, panelTop) &&
        rect.bottom + edge <= Math.min(innerHeight, panelBottom),
      optionVisible: bounds.top >= Math.max(0, panelTop, top) &&
        bounds.bottom <= Math.min(innerHeight, panelBottom, top + list.clientHeight),
    };
  });
  assert.deepEqual(actual, { name, focused: true, inputVisible: true, optionVisible: true });
}

async function screenEdge(page, url, mode, nested) {
  await page.goto(url + "?" + mode + (nested ? "&panel" : "&document") + "#edge");
  const input = page.getByRole("combobox");
  await page.waitForFunction(() => document.querySelectorAll('[role="option"]').length === 40);
  await page.evaluate(nested => {
    const root = document.getElementById("root");
    const before = document.createElement("div");
    before.style.height = nested ? "130px" : "160px";
    const after = document.createElement("div");
    after.style.height = "260px";
    if (nested) {
      const panel = document.createElement("main");
      panel.style.cssText = "height:212px;overflow:auto;border:1px solid";
      root.replaceWith(panel);
      panel.append(before, root, after);
    } else {
      root.before(before);
      root.after(after);
    }
  }, nested);
  await page.keyboard.press("Tab");
  assert(await input.evaluate(el => el.matches(":focus-visible")));
  const offset = () => page.evaluate(() => [scrollY, document.querySelector("main")?.scrollTop ?? 0]);
  await page.keyboard.press("ArrowUp");
  await visiblePair(input, "Team 39");
  const moved = await offset();
  assert(moved[nested ? 1 : 0] > 0);
  if (nested) assert.equal(moved[0], 0);
  await page.keyboard.press("ArrowDown");
  await visiblePair(input, "Team 0");
  assert.deepEqual(await offset(), moved);
  await page.keyboard.press("Enter");
  assert.equal(await page.locator("[data-changes]").textContent(), "선택 ID 0");
  await page.evaluate(() => window.dispose());
  console.log("320x240", mode, nested ? "panel" : "document", moved);
}

async function shortViewport(page, url, mode) {
  await page.goto(url + "?" + mode);
  const input = page.getByRole("combobox");
  const press = key => page.keyboard.press(key);
  await input.fill("many");
  await page.getByRole("option", { name: "Team 39" }).waitFor();
  const initial = await page.evaluate(() => window.scrollY);
  for (const [key, name] of [["ArrowUp", "Team 39"], ["ArrowDown", "Team 0"]]) {
    await press(key);
    await visiblePair(input, name);
    assert.equal(await page.evaluate(() => window.scrollY), initial);
  }
  // Make enough tags to overflow, then reach every button with the keyboard.
  for (let i = 0; i < 9; i++) {
    if (i > 0) {
      await input.fill("many");
      await page.getByRole("option", { name: "Team 39" }).waitFor();
      for (let j = 0; j <= i; j++) await press("ArrowDown");
    }
    await press("Enter");
    await page.waitForFunction(() => document.querySelector("#root").dataset.finished === "");
  }
  const buttons = page.getByRole("button");
  assert.equal(await buttons.count(), 9);
  for (let i = 0; i < 9; i++) {
    await press(mode === "cards" ? "Shift+Tab" : "Tab");
    assert(await buttons.nth(mode === "cards" ? 8 - i : i).evaluate(el => {
      const box = el.getBoundingClientRect();
      const parent = el.parentElement.getBoundingClientRect();
      return el.matches(":focus-visible") && box.top >= Math.max(0, parent.top) &&
        box.bottom <= Math.min(innerHeight, parent.bottom);
    }));
  }
  await press("Space");
  assert(await input.evaluate(el => el.matches(":focus-visible") && el.getBoundingClientRect().top >= 0));
  await page.evaluate(() => window.dispose());
  console.log("320x240", mode, "40 options, 9 tags passed");
}

async function formSubmission(page, url, mode) {
  await page.goto(url + "?" + mode + "&form");
  const input = page.getByRole("combobox");
  const press = key => page.keyboard.press(key);
  await page.evaluate(() => {
    const root = document.getElementById("root");
    const form = document.createElement("form");
    const submit = document.createElement("button");
    submit.type = "submit";
    submit.textContent = "제출";
    root.replaceWith(form);
    form.append(root, submit);
    window.submissions = [];
    form.onsubmit = event => {
      event.preventDefault();
      window.submissions.push(root.querySelector("[data-changes]").textContent);
    };
  });
  const check = async (changes, ids, submitted = []) => {
    const output = page.locator("[data-changes]");
    assert.equal(await output.textContent(), "선택 ID " + ids);
    assert.equal(await output.getAttribute("data-changes"), String(changes));
    assert.deepEqual(await page.evaluate(() => window.submissions), submitted);
  };
  await input.focus();
  await page.getByRole("option", { name: "기획" }).waitFor();
  await press("ArrowDown");
  await press("Enter");
  await check(1, "a");

  const waiting = hold("pending");
  await input.fill("pending");
  const respond = await waiting;
  await page.getByText("검색 중", { exact: true }).waitFor();
  await press("Enter");
  await check(1, "a");
  pending.delete("pending");
  respond(rows);
  await page.getByRole("option", { name: "개발" }).waitFor();
  await press("Enter");
  await check(1, "a");
  await press("ArrowUp");
  await press("Enter");
  await check(2, "a,c");

  for (const [query, text] of [
    ["disabled", /검색 결과 1개/], ["empty", /검색 결과 없음/], ["error", /검색할 수 없습니다|검색 오류/],
  ]) {
    await input.fill(query);
    await page.getByRole("status").filter({ hasText: text }).waitFor();
    await press("ArrowDown");
    await press("Enter");
    await check(2, "a,c");
  }
  await press("Escape");
  await press("Enter");
  await check(2, "a,c", ["선택 ID a,c"]);
  await page.getByRole("button", { name: "제출" }).click();
  await check(2, "a,c", ["선택 ID a,c", "선택 ID a,c"]);
  await page.evaluate(() => window.dispose());
  console.log("form", mode, "2 changes; 0 search submits, 2 host submits");
}

async function exercise(page, url, mode) {
  await page.goto(url + "?" + mode);
  const input = page.getByRole("combobox", { name: "팀" });
  const option = name => page.getByRole("option", { name, exact: true });
  const remove = name => page.getByRole("button", {
    name: (mode === "default" ? "" : "#") + name + (mode === "cards" ? " 삭제" : " 제거"),
    exact: true,
  });
  const press = key => page.keyboard.press(key);
  const trace = [];
  const cdp = await page.context().newCDPSession(page);
  const ax = async () => {
    const { nodes } = await cdp.send("Accessibility.getFullAXTree");
    return nodes.filter(node => !node.ignored);
  };
  async function check(ids, count) {
    const output = page.locator("[data-changes]");
    assert.equal(await output.textContent(), "선택 ID " + ids);
    assert.equal(await output.getAttribute("data-changes"), String(count));
    assert(await input.evaluate(el => el === document.activeElement));
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    trace.push([ids, count]);
  }
  async function focused(control) {
    assert(await control.evaluate(el => el.matches(":focus-visible") && getComputedStyle(el).outlineStyle !== "none"));
  }
  async function active(name) {
    const id = await input.getAttribute("aria-activedescendant");
    assert(id);
    assert.equal(await option(name).getAttribute("id"), id);
    assert.equal(await input.getAttribute("aria-controls"), await page.getByRole("listbox").getAttribute("id"));
    await focused(input);
  }
  async function collapsed() {
    assert.equal(await input.getAttribute("aria-expanded"), "false");
    assert.equal(await input.getAttribute("aria-activedescendant"), null);
    const nodes = await ax();
    assert(!nodes.some(n => n.role.value === "listbox"));
    assert(nodes.some(n => n.role.value === "status"));
    const combo = nodes.find(n => n.role.value === "combobox");
    assert(!combo.properties.some(p => p.name === "expanded" && p.value.value));
  }
  await input.waitFor();
  await press("Tab");
  await focused(input);
  await option("기획").waitFor();
  const tree = await page.locator("body").ariaSnapshot();
  assert.match(tree, /combobox "팀"/);
  assert.match(tree, /listbox "팀"/);
  assert.match(tree, /option "운영" .*disabled/);
  assert.match(tree, /status/);
  const above = await page.getByRole("listbox").evaluate(el =>
    el.getBoundingClientRect().top < document.querySelector("input").getBoundingClientRect().top);
  assert.equal(above, mode === "cards");
  await press("ArrowDown");
  await active("기획");
  const nodes = await ax();
  const combo = nodes.find(node => node.role.value === "combobox" && node.name.value === "팀");
  const target = nodes.find(node => node.role.value === "option" && node.name.value === "기획");
  assert(combo && target && nodes.some(node => node.role.value === "listbox" && node.name.value === "팀"));
  const relation = combo.properties.find(p => p.name === "activedescendant");
  assert.equal(relation?.value.relatedNodes[0].backendDOMNodeId, target.backendDOMNodeId);
  if (mode !== "cards") {
    assert.deepEqual(await option("기획").evaluate(el => [
      getComputedStyle(el).backgroundColor, getComputedStyle(el).color,
      getComputedStyle(el).outlineColor, getComputedStyle(document.querySelector(".team-picker")).gap,
    ]), ["rgb(210, 230, 250)", "rgb(10, 20, 30)", "rgb(20, 80, 140)", "13px"]);
  }
  await press("ArrowDown");
  await active("개발");
  await press("Escape");
  assert.equal(await input.getAttribute("aria-expanded"), "false");
  assert.equal(await input.getAttribute("aria-activedescendant"), null);
  await check("", 0);
  await checkEditing(page, input);
  await press("Escape");
  await press("ArrowUp");
  await press("Enter");
  await check("c", 1);
  const tag = remove("개발");
  const visible = (await tag.innerText()).replace(/ ×$/, "");
  const button = (await ax()).find(n => n.role.value === "button");
  assert(button.name.value.includes(visible));
  if (mode !== "default") assert.match(visible, /#개발/);
  if (mode === "cards") assert.equal(visible, button.name.value);
  await page.waitForFunction(() => document.querySelector("#root").dataset.finished === "");
  await press("ArrowDown");
  assert.equal(await option("개발").getAttribute("aria-selected"), "true");
  assert.match(await page.locator("body").ariaSnapshot(), /option "개발" .*selected/);
  await input.dispatchEvent("compositionstart");
  await input.fill("ㅎ");
  await press("ArrowDown");
  await press("Enter");
  await check("c", 1);
  await input.dispatchEvent("compositionend");
  await page.waitForFunction(() => document.querySelector("#root").dataset.finished === "ㅎ");
  const replies = new Map();
  for (const query of ["slow", "reject"]) {
    const waiting = hold(query);
    await input.fill(query);
    replies.set(query, await waiting);
    await page.getByText("검색 중", { exact: true }).waitFor();
    await collapsed();
    assert.equal(await page.getByRole("option").count(), 0);
    await check("c", 1);
  }
  await input.fill("fast");
  await option("기획").waitFor();
  await press("ArrowDown");
  for (const [query, result] of [["slow", []], ["reject", { error: "private" }]]) {
    replies.get(query)(result);
    pending.delete(query);
    await page.waitForFunction(q => document.querySelector("#root").dataset.finished === q, query);
    await active("기획");
    await check("c", 1);
  }
  if (mode !== "default") assert.match(await option("기획").innerText(), /→/);
  await press("Enter");
  await check("c,a", 2);
  await press(mode === "cards" ? "Shift+Tab" : "Tab");
  if (mode === "cards") await press("Shift+Tab");
  await focused(remove("개발"));
  await press("Space");
  await check("a", 3);
  await remove("기획").click();
  await check("", 4);
  await input.fill("empty");
  await page.getByText("검색 결과 없음").waitFor();
  await collapsed();
  await input.fill("error");
  await page.getByText(/검색할 수 없습니다|검색 오류/).waitFor();
  await collapsed();
  assert.doesNotMatch(await page.locator("body").textContent(), /private/);
  await input.fill("");
  await option("기획").waitFor();
  // Playwright normally refuses to send a click to an aria-disabled node.
  await option("운영").click({ force: true });
  await check("", 4);
  await option("기획").click();
  await check("a", 5);
  await remove("기획").tap();
  await check("", 6);
  await option("개발").tap();
  await check("c", 7);
  const received = hold("slow");
  await input.fill("slow");
  await page.getByText("검색 중", { exact: true }).waitFor();
  const respond = await received;
  await page.evaluate(() => window.dispose());
  assert.equal(await page.evaluate(() => window.live.size), 0);
  respond([]);
  pending.delete("slow");
  await page.waitForFunction(() => document.querySelector("#root").dataset.finished === "slow");
  assert.equal(await page.locator("#root").innerHTML(), "");
  await cdp.detach();
  return trace;
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const url = "http://127.0.0.1:" + server.address().port + "/";
  for (const width of [320, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 800 }, hasTouch: true });
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on("pageerror", error => errors.push(error));
    page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
    await page.goto(url);
    await page.waitForFunction(() => document.title === "passed");
    let expected;
    for (const mode of ["default", "slots", "cards"]) {
      const trace = await exercise(page, url, mode);
      console.log(browser.version(), width, mode, JSON.stringify(trace));
      if (expected) assert.deepEqual(trace, expected);
      else expected = trace;
    }
    if (width === 320) {
      await page.setViewportSize({ width, height: 240 });
      for (const mode of ["default", "slots", "cards"]) {
        await formSubmission(page, url, mode);
        await shortViewport(page, url, mode);
        await screenEdge(page, url, mode, false);
        await screenEdge(page, url, mode, true);
      }
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  server.close();
  server.closeAllConnections();
  await browser.close();
}
