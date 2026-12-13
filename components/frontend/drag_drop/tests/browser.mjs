import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { context } from "esbuild";
import { chromium } from "playwright-core";

const output = await mkdtemp(join(tmpdir(), "drag-"));
let build, browser;
try {
  await writeFile(join(output, "index.html"), `<!doctype html><html lang="ko">
    <meta charset="utf-8"><link rel="icon" href="data:,"><link rel="stylesheet" href="/consumer.css">
    <style>.custom, .tasks { --sc-dd-gap: 16px; --sc-dd-accent: #305555; }</style>
    <div id="root"></div><script src="/consumer.js"></script></html>`);
  build = await context({ stdin: { contents: `
    import { verify as list } from "./examples/basic";
    import { verify as board } from "./examples/board";
    if (location.search === "?list" || location.search === "?board") {
      (location.search === "?list" ? list() : board()).then(() => {
        document.getElementById("root").dataset.ready = "true";
      });
    } else import("./tests/consumer");
  `, resolveDir: process.cwd() }, entryNames: "consumer", bundle: true,
    jsx: "automatic", outdir: output });
  const { port } = await build.serve({ host: "127.0.0.1", port: 0, servedir: output });
  const url = "http://127.0.0.1:" + port + "/";
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  const page = await browser.newPage({ hasTouch: true, viewport: { width: 1280, height: 1100 } });
  const cdp = await page.context().newCDPSession(page);
  page.setDefaultTimeout(3500);
  const errors = [];
  page.on("pageerror", error => { console.error(error); errors.push(error.message); });
  page.on("console", msg => { if (msg.type() === "error") errors.push(msg.text()); });
  const press = key => page.keyboard.press(key);
  const handle = id => page.getByRole("button", { name: id + " 이동", exact: true });
  const status = page.getByRole("status");
  const preview = page.locator(".sc-dd-preview");
  const events = () => page.evaluate(() => window.events);
  const state = () => page.getByRole("button").allTextContents();
  const waitStatus = text => status.filter({ hasText: text }).waitFor();
  async function point(locator) {
    const { x, y, width, height } = await locator.boundingBox();
    return { x: x + width / 2, y: y + height / 2 };
  }
  async function touch(type, point) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touch" + type, touchPoints: point ? [point] : [] });
  }
  const captured = () => page.evaluate(() => document.body.hasPointerCapture(window.lastPointer));
  async function start(input, id) {
    const button = handle(id);
    await button.focus();
    if (input === "keyboard") await press("Space");
    else {
      const p = await point(button);
      if (input === "mouse") {
        await page.mouse.move(p.x, p.y);
        await page.mouse.down();
      } else await touch("Start", p);
    }
    await preview.waitFor();
    if (input !== "keyboard") assert(await captured());
    assert.equal(await preview.getAttribute("aria-hidden"), "true");
    assert.equal(await button.getAttribute("aria-pressed"), "true");
  }
  async function move(input, locator, key) {
    if (input === "keyboard") return press(key);
    const p = await point(locator);
    if (input === "mouse") await page.mouse.move(p.x, p.y, { steps: 4 });
    else await touch("Move", p);
  }
  async function end(input, cancel = false) {
    if (cancel && input !== "touch") await press("Escape");
    else if (input === "keyboard") await press("Space");
    if (input === "mouse") await page.mouse.up();
    if (input === "touch") await touch(cancel ? "Cancel" : "End");
    await preview.waitFor({ state: "detached" });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  }
  async function focused(id) {
    assert(await handle(id).evaluate(el => el === document.activeElement &&
      getComputedStyle(el).outlineStyle !== "none"));
  }

  await page.addInitScript(() => {
    window.addEventListener("pointerdown", event => window.lastPointer = event.pointerId, true);
  });
  for (const width of [1280, 320]) {
    await page.setViewportSize({ width, height: 1100 });
    for (const input of ["keyboard", "mouse", "touch"]) {
      for (const board of [false, true]) {
        await page.goto(url + (board ? "?board" : "?list"));
        await page.locator("[data-ready]").waitFor();
        const id = board ? "메뉴" : "검토";
        const target = board ? page.getByText("빈 그룹") : handle("초안");
        const text = board ? "진행 1번째" : "할 일 2번째";
        const tree = await page.locator("body").ariaSnapshot();
        assert.match(tree, /button ".* 이동"/);
        assert.match(tree, board ? /list "대기"/ : /list "할 일"/);
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        for (const cancel of [true, false]) {
          await start(input, id);
          await move(input, target, board ? "ArrowRight" : "ArrowDown");
          await waitStatus(text);
          await end(input, cancel);
          await waitStatus(cancel ? "취소" : "요청");
          await focused(id);
          const list = page.getByRole("list", { name: board ? "진행" : "할 일" });
          if (board) assert.equal(await list.getByRole("button").count(), Number(!cancel));
          else assert.equal(await list.getByRole("button").nth(cancel ? 0 : 1).getAttribute("aria-label"), "검토 이동");
        }
        console.log(width, input, board ? "board" : "list", "cancel + drop");
      }
    }
  }
  async function listeners() {
    const entries = [];
    for (const expression of ["window", "document", "document.body"]) {
      const { result } = await cdp.send("Runtime.evaluate", { expression });
      const { listeners } = await cdp.send("DOMDebugger.getEventListeners", { objectId: result.objectId });
      entries.push(...listeners.map(l => expression + ":" + l.type + ":" + l.useCapture));
      await cdp.send("Runtime.releaseObject", { objectId: result.objectId });
    }
    return entries.sort();
  }

  const from = { groupId: "a", index: 1 };
  const origin = { itemId: "b", from };
  const proposal = { ...origin, to: { groupId: "empty", index: 0 } };
  const original = [{ id: "a", items: ["a", "b"] }, { id: "empty", items: [] }, { id: "c", items: ["z"] }];
  const policy = value => page.evaluate(value => window.config.policy = value, value);
  const empty = page.getByText("빈 그룹");
  for (const input of ["keyboard", "mouse", "touch"]) {
    await page.goto(url);
    await handle("b").waitFor();
    // Initialize Playwright’s main-world helpers before counting listeners.
    assert.equal(await handle("b").evaluate(el => getComputedStyle(el).backgroundColor), "rgb(48, 85, 85)");
    const baseline = await listeners();
    for (const mode of ["allow", "deny", "throw", "invalid", "late"]) {
      const initial = mode === "late" || mode === "allow";
      await policy(initial ? "allow" : mode);
      await page.evaluate(() => window.events.length = 0);
      await start(input, "b");
      assert.doesNotMatch(await page.locator("body").ariaSnapshot(), /미리보기/);
      await move(input, empty, "ArrowRight");
      await waitStatus("empty 1번째 이동 " + (initial ? "가능" : "금지"));
      assert.equal(await page.locator('[data-sc-target="true"]').textContent(), "빈 그룹");
      if (input === "keyboard") await press("ArrowDown");
      else await move(input, empty);
      if (mode === "late") await policy("deny");
      await end(input);
      const log = await events();
      const expected = mode === "allow" ? ["drop", proposal] : ["cancel", { ...origin, reason: "denied" }];
      assert.deepEqual(log[0], ["start", origin]);
      assert.deepEqual(log.at(-1), expected);
      assert(log.slice(1, -1).every(([name]) => name === "move"));
      const visits = log.filter(([name, value]) => name === "move" && value.move.to.groupId === "empty");
      const visit = allowed => ["move", { move: proposal, allowed }];
      assert.deepEqual(visits, mode === "late" ? [visit(true), visit(false)] : [visit(initial)]);
      assert.deepEqual(await state(), ["a 이동", "b 이동", "z 이동"]);
      assert.deepEqual(await page.evaluate(() => window.original), original);
      await focused("b");
      assert.deepEqual(await listeners(), baseline);
    }
    await policy("allow");
    await start(input, "b");
    await end(input);
    assert.deepEqual((await events()).at(-1), ["cancel", { ...origin, reason: "unchanged" }]);
    await start(input, "b");
    if (input === "keyboard") await press("ArrowRight");
    await move(input, handle("z"), "ArrowRight");
    await waitStatus("c 1번째");
    await end(input);
    assert.deepEqual((await events()).at(-1), ["drop", { ...origin, to: { groupId: "c", index: 0 } }]);
    if (input !== "keyboard") {
      await start(input, "b");
      await move(input, empty);
      await waitStatus("empty 1번째");
      if (input === "mouse") await page.mouse.move(1, 1);
      else await touch("Move", { x: 1, y: 1 });
      await end(input);
      assert.deepEqual((await events()).at(-1), ["cancel", { ...origin, reason: "outside" }]);
    }
    if (input === "keyboard") {
      await start(input, "b");
      await press("ArrowRight");
      await press("ArrowRight");
      await press("ArrowDown");
      await waitStatus("c 2번째");
      await press("ArrowLeft");
      await waitStatus("empty 1번째");
      await press("Tab");
      await waitStatus("사용자 취소");
      assert.deepEqual((await events()).at(-1), ["cancel", { ...origin, reason: "cancelled" }]);
      await focused("b");
    }
    for (const replacement of [[original[0], original[2]], [...original].reverse(),
      [{ id: "a", items: ["b", "a"] }, ...original.slice(1)],
      [{ id: "c", items: ["z"] }], []]) {
      await page.evaluate(() => window.events.length = 0);
      await start(input, "b");
      await move(input, empty, "ArrowRight");
      await waitStatus("empty 1번째");
      await page.evaluate(groups => window.setGroups(groups), replacement);
      await waitStatus("목록 변경");
      if (replacement.length) await focused(replacement.length === 1 ? "z" : "b");
      else assert(await page.locator(".sc-dd").evaluate(el => el === document.activeElement));
      await preview.waitFor({ state: "detached" });
      if (input === "keyboard") await press("ArrowRight");
      else {
        assert.equal(await captured(), false);
        await end(input);
      }
      const log = await events();
      assert.deepEqual(log.at(-1), ["cancel", { ...origin, reason: "changed" }]);
      assert.equal(log.filter(([name]) => name === "cancel" || name === "drop").length, 1);
      await page.evaluate(() => window.setGroups(window.original));
      await handle("b").waitFor();
      assert.deepEqual(await listeners(), baseline);
    }
    await start(input, "b");
    await move(input, empty, "ArrowRight");
    await waitStatus("empty 1번째");
    await page.evaluate(() => window.setGroups([...window.original]));
    await waitStatus("empty 1번째");
    if (input === "keyboard") {
      await handle("b").dispatchEvent("keydown", { key: " ", code: "Space", isComposing: true });
      assert.equal(await preview.count(), 1);
    }
    const before = await events();
    await page.evaluate(() => window.unmount());
    if (input !== "keyboard") assert.equal(await captured(), false);
    await end(input);
    assert.deepEqual(await events(), before);
    assert.equal(await page.locator("[data-dnd-overlay], [role=status], [aria-live]").count(), 0);
    assert(await page.evaluate(() => document.activeElement === document.body));
    assert.deepEqual(await listeners(), baseline.filter(e => !e.startsWith("window:touchmove:")));
    console.log(input, "policy, unchanged, cross, replacement, unmount and listener checks passed");
  }

  // Ending a gesture requires the matching input from its own handle.
  await page.setViewportSize({ width: 1280, height: 1100 });
  const terminal = async () => (await events()).filter(([name]) => ["drop", "cancel"].includes(name));
  const cancelled = [["cancel", { ...origin, reason: "cancelled" }]];
  for (const input of ["keyboard", "mouse", "touch"]) {
    await page.goto(url);
    await handle("b").evaluate(el => el.focus());
    const baseline = await listeners();
    await start(input, "b");
    await move(input, empty, "ArrowRight");
    await waitStatus("empty 1번째");
    const ignored = await handle("b").evaluate(el => {
      return [{ isComposing: true }, { keyCode: 229 }, {}].map((init, index) => {
        const event = new KeyboardEvent("keydown", {
          key: "Escape", bubbles: true, cancelable: true, ...init,
        });
        if (index === 2) event.preventDefault();
        return el.dispatchEvent(event);
      });
    });
    assert.deepEqual(ignored, [true, true, false]);
    assert.deepEqual(await terminal(), []);
    assert.equal(await preview.count(), 1);
    await page.setViewportSize({ width: 1280 - ["keyboard", "mouse", "touch"].indexOf(input) * 20, height: 1000 });
    await preview.waitFor({ state: "detached" });
    if (input !== "keyboard") await end(input);
    assert.deepEqual(await terminal(), cancelled);
    assert.deepEqual(await state(), ["a 이동", "b 이동", "z 이동"]);
    await focused("b");
    assert.deepEqual(await listeners(), baseline);
  }

  await page.goto(url + "?peers");
  const search = page.getByRole("textbox");
  await search.waitFor();
  assert.deepEqual(await page.locator("#nested").evaluate(el =>
    [getComputedStyle(el).listStyleType, getComputedStyle(el.querySelector("span")).minHeight]),
    ["decimal", "0px"]);
  // Move focus in the same task, before the engine delivers dragstart.
  const beforeStart = await listeners();
  assert(await handle("b").evaluate(el => {
    el.focus();
    const accepted = !el.dispatchEvent(new KeyboardEvent("keydown", {
      key: " ", code: "Space", bubbles: true, cancelable: true, composed: true,
    }));
    document.querySelector("input").focus();
    return accepted;
  }));
  await page.evaluate(() => new Promise(resolve =>
    requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve)))));
  await press("Space");
  assert.equal(await search.inputValue(), " ");
  assert(await search.evaluate(el => el.matches(":focus")));
  assert.deepEqual(await events(), []);
  assert.equal(await preview.count(), 0);
  assert.deepEqual(await listeners(), beforeStart);
  await search.fill("");
  await start("keyboard", "b");
  await press("ArrowRight");
  await waitStatus("empty 1번째");
  await search.click();
  await press("Space");
  assert.equal(await search.inputValue(), " ");
  await page.keyboard.type("a b");
  await press("ArrowLeft");
  await press("Space");
  assert.equal(await search.inputValue(), " a  b");
  assert(await search.evaluate(el => el.matches(":focus")));
  await preview.waitFor({ state: "detached" });
  assert.deepEqual(await terminal(), cancelled);
  for (const input of ["mouse", "keyboard"]) {
    await page.evaluate(() => window.events.length = 0);
    await start(input, "b");
    await handle("other").focus();
    await press("Space");
    await waitStatus("other 이동 시작");
    assert.equal(await preview.count(), 1);
    await press("Escape");
    if (input === "mouse") await page.mouse.up();
    await preview.waitFor({ state: "detached" });
    assert.deepEqual(await terminal(), cancelled);
    assert.deepEqual((await events()).filter(([name]) => name.startsWith("peer")),
      [["peer-start"], ["peer-cancel"]]);
    await focused("other");
  }

  for (const reaction of ["grant", "revoke", "deny", "state", "replace", "unmount"]) {
    await page.goto(url);
    await start("mouse", "b");
    await page.evaluate(reaction => {
      window.config.reaction = reaction;
      if (["grant", "revoke", "unmount"].includes(reaction)) window.config.policy = "deny";
    }, reaction);
    await cdp.send("Input.dispatchMouseEvent", {
      type: "mouseReleased", button: "left", ...await point(empty),
    });
    await preview.waitFor({ state: "detached" });
    const reason = reaction === "replace" ? "changed" : "denied";
    const outcome = reaction === "grant" ? ["drop", proposal] : ["cancel", { ...origin, reason }];
    assert.deepEqual(await terminal(), reaction === "unmount" ? [] : [outcome]);
    if (["grant", "revoke", "deny", "state"].includes(reaction)) {
      const visits = (await events()).filter(([name, value]) =>
        name === "move" && value.move.to.groupId === "empty");
      const granting = reaction === "grant" || reaction === "revoke";
      assert.deepEqual(visits.map(([, value]) => value.allowed), [!granting, granting]);
    }
    assert.deepEqual(await page.evaluate(() => window.original), original);
  }

  await page.goto(url);
  await start("mouse", "a");
  await move("mouse", handle("b"));
  await waitStatus("a 2번째");
  const endSlot = page.getByRole("region", { name: "a", exact: true }).getByText("맨 끝");
  await move("mouse", endSlot);
  await page.locator('.sc-dd-end[data-sc-target="true"]').waitFor();
  assert.equal(await page.locator('[data-sc-target="true"]').count(), 1);
  await end("mouse");
  const last = (await events()).filter(([name, value]) =>
    name === "move" && value.move.to.groupId === "a" && value.move.to.index === 1);
  assert.equal(last.length, 1);

  await page.goto(url + "?shadow");
  await start("mouse", "b");
  await move("mouse", empty);
  await waitStatus("empty 1번째");
  await end("mouse");
  assert.deepEqual(await terminal(), [["drop", proposal]]);

  await page.goto(url);
  await start("keyboard", "b");
  await press("ArrowRight");
  await waitStatus("empty 1번째");
  const beforeTranslation = await events();
  await page.evaluate(() => window.setEnglish(true));
  await waitStatus("Allowed empty");
  assert.deepEqual(await events(), beforeTranslation);
  const english = page.getByRole("button", { name: "Move b" });
  assert.equal(await english.textContent(), "Move b");
  assert.match(await page.locator("body").ariaSnapshot(), /button "Move b"/);
  await page.getByText("Press Space to move").waitFor();
  await page.getByText("Empty", { exact: true }).last().waitFor();
  await press("Space");
  await waitStatus("Requested b");
  await english.focus();
  await press("Space");
  await waitStatus("Started b");
  await policy("deny");
  await press("ArrowRight");
  await waitStatus("Blocked empty");
  await press("Space");
  await waitStatus("b denied");
  console.log("resize, input ownership, IME, policy recheck, highlighting, shadow root and translation passed");
  assert.deepEqual(errors, []);
  console.log("Chrome", browser.version());
} finally {
  await browser?.close();
  await build?.dispose();
  await rm(output, { recursive: true, force: true });
}
