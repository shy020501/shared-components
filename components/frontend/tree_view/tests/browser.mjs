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
    const byId = new Map(nodes.map(node => [node.nodeId, node]));
    const root = nodes.find(n => n.role.value === "tree" && !n.ignored);
    assert.equal(root.name.value, category ? "카테고리" : "파일 탐색기");
    assert.equal(root.description?.value ?? "", await status.textContent());
    const children = (node, role) => node.childIds.map(id => byId.get(id))
      .filter(child => !child.ignored && child.role.value === role);
    const ax = [];
    function branch(parent) {
      return children(parent, "treeitem").map(item => {
        ax.push(item);
        assert.equal(item.parentId, parent.nodeId);
        const groups = children(item, "group");
        const index = labels.indexOf(item.name.value);
        assert.equal(groups.length, expanded[index] ? 1 : 0);
        if (groups.length) assert.equal(groups[0].parentId, item.nodeId);
        return [index, groups.length ? branch(groups[0]) : []];
      });
    }
    const expected = parent => indices.filter(i => [null, 0, 1, 0, null][i] === parent)
      .map(i => [i, expected(i)]);
    assert.deepEqual(branch(root), expected(null));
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
      const node = ax[k];
      assert.equal(node.name.value, labels[i]);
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
  const status = await page.locator('[role="status"]').elementHandle();
  async function announcement(message) {
    assert(await tree.evaluate((el, live) => live.isConnected && !el.contains(live), status));
    assert.equal(await status.textContent(), message);
    assert.equal(await tree.getAttribute("aria-describedby"), message ? await status.getAttribute("id") : null);
  }
  await announcement("");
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
  await announcement(category ? "등록된 분류가 없습니다." : "항목이 없습니다.");
  await check([], [], []);
  await action("복원");
  await focus(0);
  await press("Shift+Tab");
  await search.fill(category ? "2" : "TXT");
  await check([0, 1, 2], [2], [true, true]);
  await search.fill("unknown");
  await announcement(category ? "일치하는 분류가 없습니다." : "검색 결과가 없습니다.");
  assert(await search.evaluate(el => el === document.activeElement));
  await check([], [], []);
  await search.fill("");
  await announcement("");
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
  await status.dispose();
  await page.evaluate(() => window.dispose());
  assert.equal(await tree.count(), 0);
  await session.detach();
  return snapshots;
}

async function exerciseFocus(page, base, width, category, clipped) {
  await page.setViewportSize({ width, height: 480 });
  const url = base + "?probe" + (category ? "&category" : "") + (clipped ? "&clip" : "");
  const show = state => page.evaluate(state => window.probe(state), state);
  const press = key => page.keyboard.press(key);
  async function focused(name) {
    const actual = await page.evaluate(() => {
      const root = document.getElementById("root").shadowRoot ?? document;
      const active = root.activeElement;
      if (!active) return null;
      const row = active.matches('[role="tree"]') ? active : active.firstElementChild;
      const { top, bottom } = row.getBoundingClientRect();
      const viewport = root.getElementById("viewport").getBoundingClientRect();
      return {
        name: active.getAttribute("aria-label"),
        outlined: active.matches(":focus-visible") && getComputedStyle(row).outlineStyle === "solid",
        visible: bottom > top && top >= Math.max(0, viewport.top) &&
          bottom <= Math.min(innerHeight, viewport.bottom),
      };
    });
    assert.deepEqual(actual, { name, outlined: true, visible: true });
  }
  await page.goto(url);
  const outside = page.getByRole("textbox", { name: "Outside" });
  await outside.focus();
  await press("Tab");
  await focused("Branch");
  // A host refresh must not undo wheel scrolling away from the active row.
  const scrollTop = () => page.evaluate(clipped => {
    const doc = document.getElementById("root").shadowRoot ?? document;
    return (clipped ? doc.getElementById("viewport") : document.scrollingElement).scrollTop;
  }, clipped);
  await page.mouse.move(100, 110);
  await page.mouse.wheel(0, 1700);
  await page.waitForFunction(clipped =>
    (clipped ? document.getElementById("viewport") : document.scrollingElement).scrollTop >= 1700,
    clipped);
  const offset = await scrollTop();
  for (let repeat = 0; repeat < 3; repeat++) {
    await show("open");
    assert.equal(await scrollTop(), offset, "host refresh reset manual scrolling");
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute("aria-label")), "Branch");
  }
  // Explicit navigation still reveals the active row. A visible row that
  // moves out of view during reordering must also remain visible.
  await press("Home");
  await focused("Branch");
  await press("ArrowRight");
  await focused("Leaf 0");
  await show("reverse");
  await focused("Leaf 0");
  await show("open");
  await focused("Leaf 0");
  for (const step of ["Home", "ArrowLeft", "remove"]) {
    await press("End");
    await focused("Leaf 79");
    if (step === "remove") await show(step);
    else await press(step);
    await focused("Branch");
  }
  await page.goto(url);
  await outside.focus();
  await show("empty");
  await show("late");
  assert(await outside.evaluate(el => el.matches(":focus")));
  await press("Tab");
  await focused("Last");
  await press("Home");
  await press("Shift+Tab");
  await show("late");
  await press("Tab");
  await focused("Branch");

  await page.goto(url + "&shadow");
  await outside.focus();
  for (const step of ["close", "remove", "empty"]) {
    await show("open");
    await press("Tab");
    await press("End");
    await focused("Leaf 79");
    await show(step);
    await focused(step === "empty" ? "Branch list" : "Branch");
    await outside.focus();
    await show("close");
    assert(await outside.evaluate(el => el.matches(":focus")));
  }
  await page.evaluate(() => {
    const input = document.body.appendChild(document.createElement("input"));
    input.focus();
    window.probe("empty");
    if (document.activeElement !== input) throw Error("outer focus changed");
  });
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
    for (const custom of [false, true]) {
      for (const clipped of [false, true]) {
        await exerciseFocus(page, base, width, custom, clipped);
      }
    }
    assert.deepEqual(errors, []);
    console.log(`Chrome ${browser.version()} · ${width}px · ${files.length} matching states + scroll, first Tab and shadow focus`);
  }
} finally {
  await browser?.close();
  await build?.dispose();
  await rm(output, { recursive: true, force: true });
}
