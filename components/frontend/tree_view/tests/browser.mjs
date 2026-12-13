import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { context } from "esbuild";
import { chromium } from "playwright-core";

async function exercise(page, base, category, width) {
  const address = base + (category ? "?category" : "?files");
  await page.setViewportSize({ width, height: 700 });
  await page.goto(address + "&verify");
  await page.waitForFunction(() => document.title === "Passed");
  await page.goto(address);
  const labels = category ? ["도서", "문학", "소설", "비공개", "음악"]
    : ["문서", "업무", "회의록.txt", "비공개", "보관함"];
  const tree = page.getByRole("tree", { name: category ? "카테고리" : "파일 탐색기" });
  const item = index => tree.getByRole("treeitem", { name: labels[index], exact: true });
  const action = name => page.getByRole("button", { name }).evaluate(button => button.click());
  const press = key => page.keyboard.press(key);
  const search = page.getByRole("searchbox");
  const session = await page.context().newCDPSession(page);
  const events = async n => assert.equal(await page.locator("b").textContent(), String(n));
  const snapshots = [];
  async function focus(index) {
    const target = index === null ? tree : item(index);
    assert(await target.evaluate(el => {
      const row = el.getAttribute("role") === "tree" ? el : el.firstElementChild;
      return el.matches(":focus-visible") && getComputedStyle(row).outlineStyle === "solid";
    }), "visible focus " + index);
  }

  async function check(indices, selected, expanded) {
    const { nodes } = await session.send("Accessibility.getFullAXTree");
    const ax = nodes.filter(n => !n.ignored && n.role.value === "treeitem");
    const dom = await tree.getByRole("treeitem").evaluateAll(items => items.map(el => ({
      name: el.getAttribute("aria-label"),
      content: el.firstElementChild.textContent,
      y: el.firstElementChild.getBoundingClientRect().y,
      level: Number(el.getAttribute("aria-level")),
      open: el.getAttribute("aria-expanded"),
      selected: el.getAttribute("aria-selected"),
      disabled: el.getAttribute("aria-disabled"),
    })));
    assert.deepEqual(dom.map(row => row.name), indices.map(i => labels[i]));
    assert.equal(ax.length, indices.length);
    for (const [k, i] of indices.entries()) {
      const row = dom[k];
      const node = ax.find(n => n.name.value === labels[i]);
      assert(node, "AX name " + labels[i]);
      const props = Object.fromEntries(node.properties.map(p => [p.name, p.value.value]));
      assert(row.content.includes(labels[i]));
      if (k) assert(row.y > dom[k - 1].y);
      assert.equal(row.level, [1, 2, 3, 2, 1][i]);
      assert.equal(props.level, row.level);
      assert.equal(row.selected, String(selected.includes(i)));
      assert.equal(props.selected, selected.includes(i));
      assert.equal(row.disabled, String(i === 3));
      assert.equal(!!props.disabled, i === 3);
      assert.equal(row.open, expanded[i] === undefined ? null : String(expanded[i]));
      assert.equal(props.expanded, expanded[i]);
    }
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.equal(await page.locator('[tabindex="0"]').count(), 1);
    snapshots.push(dom.map(({ level, open, selected, disabled }) => [level, open, selected, disabled]));
  }

  await tree.waitFor();
  await check([0, 4], [], [false]);
  await press("Tab");
  await press("Tab");
  await focus(0);
  await press("ArrowRight");
  await press("ArrowRight");
  await focus(1);
  await press("ArrowRight");
  await press("ArrowRight");
  await focus(2);
  await press("Enter");
  const all = [0, 1, 2, 3, 4];
  await check(all, [2], [true, true]);
  await events(3);
  await page.evaluate(custom => window.show(custom), !category);
  await focus(2);
  await check(all, [2], [true, true]);
  assert.equal(await tree.getByText(category ? /단계/ : /📄/).count(), category ? 0 : 5);
  await page.evaluate(custom => window.show(custom), category);
  await focus(2);
  await press("ArrowDown");
  await focus(3);
  await press("Space");
  await events(3);
  await press("End");
  await focus(4);
  await press("Home");
  await focus(0);
  await press("ArrowDown");
  await press("ArrowRight");
  await press("ArrowLeft");
  await focus(1);
  await press("ArrowLeft");
  await check([0, 1, 3, 4], [], [true, false]);
  await press("ArrowRight");
  await press("ArrowRight");
  await action(category ? "소설 제외" : "회의록 제외");
  await focus(1);
  await check([0, 1, 3, 4], [], [true]);
  await action("복원");
  await press("ArrowRight");
  await focus(2);
  await action("모두 접기");
  await focus(0);
  await check([0, 4], [], [false]);
  await events(5);
  await action("비우기");
  await focus(null);
  await check([], [], []);
  await action("복원");
  await focus(0);
  await press("Shift+Tab");
  await search.fill(category ? "2" : "TXT");
  await check([0, 1, 2], [2], [true, true]);
  await search.fill("unknown");
  await check([], [], []);
  await search.fill("");
  assert(await search.evaluate(el => el === document.activeElement));
  await check([0, 4], [], [false]);
  await events(5);
  await tree.getByText("▸", { exact: true }).click();
  await events(6);
  await tree.getByText(labels[1], { exact: true }).click();
  await events(7);
  assert.equal(await page.locator("output").textContent(), category ? "2, 1" : "docs/work");
  await tree.getByText(labels[3], { exact: true }).click();
  await events(7);
  await press("ArrowUp");
  await focus(1);
  await press("Space");
  await events(8);
  assert.equal(await page.locator("output").textContent(), category ? "2" : "docs/work");
  if (category) {
    const marker = await item(1).evaluate(el => {
      const row = el.firstElementChild;
      return [getComputedStyle(row).paddingInlineStart, getComputedStyle(row).outlineColor,
        getComputedStyle(row.lastElementChild).paddingTop];
    });
    assert.deepEqual(marker, ["16px", "rgb(0, 99, 79)", "8px"]);
    await press("Space");
    assert.equal(await item(1).evaluate(el => getComputedStyle(el.firstElementChild).backgroundColor),
      "rgb(216, 247, 236)");
  }
  await page.evaluate(() => window.dispose());
  assert.equal(await tree.count(), 0);
  await session.detach();
  return snapshots;
}

const output = await mkdtemp(join(tmpdir(), "tree-"));
let build, browser;
try {
  await writeFile(join(output, "index.html"), `<!doctype html><meta charset="utf-8">
    <link rel="icon" href="data:,"><link rel="stylesheet" href="/consumer.css">
    <div id="root"></div><script src="/consumer.js"></script>`);
  build = await context({ entryPoints: ["consumer.tsx"], bundle: true, jsx: "automatic", outdir: output });
  const { port } = await build.serve({ host: "127.0.0.1", port: 0, servedir: output });
  const base = `http://127.0.0.1:${port}/`;
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", err => errors.push(err.message));
  page.on("console", msg => { if (msg.type() === "error") errors.push(msg.text()); });
  page.on("requestfailed", req => errors.push(req.url()));
  for (const width of [320, 1280]) {
    const files = await exercise(page, base, false, width);
    const categories = await exercise(page, base, true, width);
    assert.deepEqual(files, categories);
    assert.deepEqual(errors, []);
    console.log(`Chrome ${browser.version()} · ${width}px · ${files.length} matching states`);
  }
} finally {
  await browser?.close();
  await build?.dispose();
  await rm(output, { recursive: true, force: true });
}
