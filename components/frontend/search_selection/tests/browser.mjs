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
  const mode = location.search.slice(1);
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
      const response = await fetch("/teams?q=" + encodeURIComponent(query));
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

async function exercise(page, url, mode) {
  await page.goto(url + "?" + mode);
  const input = page.getByRole("combobox", { name: "팀" });
  const option = name => page.getByRole("option", { name, exact: true });
  const remove = name => page.getByRole("button", { name: name + " 제거" });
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
  await press("ArrowUp");
  await press("Enter");
  await check("c", 1);
  if (mode !== "default") assert.match(await remove("개발").innerText(), /#개발/);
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
  await input.fill("error");
  await page.getByText(/검색할 수 없습니다|검색 오류/).waitFor();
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
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  server.close();
  server.closeAllConnections();
  await browser.close();
}
