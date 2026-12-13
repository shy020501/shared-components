// Run in a consumer with examples/, separate from the validation tools.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { basename } from "node:path";
import { build } from "esbuild";
import { chromium } from "playwright-core";

const bundle = await build({
  entryPoints: ["examples/interaction.tsx"], bundle: true, write: false, outdir: "dist",
  jsx: "automatic", define: { "process.env.NODE_ENV": '"production"' },
});
const files = new Map(bundle.outputFiles.map(file => ["/" + basename(file.path), file.contents]));
files.set("/", `<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,">
  <link rel="stylesheet" href="interaction.css">
  <button id="outside">Outside</button><input><textarea></textarea><select><option>X</option></select>
  <div contenteditable="true"><span>edit</span></div>
  <svg width="30" height="30"><a id="svg-link" href="#fixture" aria-label="palette">
    <rect width="30" height="30"/></a></svg>
  <div id="fixture"></div><div id="root"></div><script src="interaction.js"></script>`);
const server = createServer((req, res) => {
  if (!files.has(req.url)) return res.writeHead(404).end();
  res.setHeader("Content-Type", req.url === "/" ? "text/html" :
    req.url.endsWith(".css") ? "text/css" : "text/javascript");
  res.end(files.get(req.url));
});
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  await new Promise((ok, fail) => server.once("error", fail).listen(0, "127.0.0.1", ok));
  for (const width of [320, 1280]) {
    for (const custom of [false, true]) await check(width, custom);
  }
} finally {
  server.close();
  await browser.close();
}

async function check(width, custom) {
  const page = await browser.newPage({ viewport: { width, height: 640 } });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", err => errors.push(err.message));
  page.on("console", msg => {
    if (msg.type() === "error" || msg.text().includes("private-filter")) errors.push(msg.text());
  });
  const cdp = await page.context().newCDPSession(page);
  async function listeners() {
    const { result } = await cdp.send("Runtime.evaluate", { expression: "document" });
    const { listeners } = await cdp.send("DOMDebugger.getEventListeners", { objectId: result.objectId });
    return listeners.filter(item => item.type === "keydown").length;
  }
  const key = value => page.keyboard.press(value);
  const trigger = page.getByRole("button", { name: "명령 열기" });
  const outside = page.locator("#outside");
  const box = page.getByRole("combobox", { name: "명령 검색" });
  const dialog = page.getByRole("dialog", { name: "명령 팔레트" });
  const button = page.getByRole("button", { name: "닫기" });
  const option = name => page.getByRole("option", { name, exact: true });
  const focus = async target => assert(await target.evaluate(el => el === document.activeElement));
  const jobs = () => page.evaluate(() => window.jobs.map(job => [job.id, job.signal.aborted]));
  const show = (shortcut, revision = 0) =>
    page.evaluate(args => window.show(...args), [custom, shortcut, revision]);
  const closed = async () => assert.equal(await dialog.count(), 0);
  const shortcut = { alt: true, key: "j" };
  await page.goto("http://127.0.0.1:" + server.address().port);
  await page.evaluate(() => window.example());
  await page.reload();
  const initial = await listeners();
  await show();
  assert.equal(await listeners(), initial + 1);
  for (const selector of ["input", "textarea", "select", "[contenteditable]"]) {
    await page.locator(selector).focus();
    await key("Control+k");
    await closed();
  }
  // Closed roots expose their editing semantics or handle the key internally.
  for (const mode of ["open", "role", "stop", "prevent"]) {
    const editor = await page.evaluateHandle(mode => {
      const host = document.body.appendChild(document.createElement("div"));
      const root = host.attachShadow({ mode: mode === "open" ? "open" : "closed" });
      const input = root.appendChild(document.createElement("input"));
      if (mode === "role") host.setAttribute("role", "textbox");
      if (mode === "stop") input.addEventListener("keydown", event => event.stopPropagation());
      if (mode === "prevent") input.addEventListener("keydown", event => event.preventDefault());
      input.focus();
      return input;
    }, mode);
    await key("Control+k");
    await closed();
    assert(await editor.evaluate(el => el.getRootNode().activeElement === el));
    await editor.evaluate(el => el.getRootNode().host.remove());
    await editor.dispose();
  }
  const inner = await page.evaluateHandle(() => {
    const host = document.body.appendChild(document.createElement("div"));
    host.tabIndex = 0;
    const root = host.attachShadow({ mode: "open" });
    const action = root.appendChild(document.createElement("button"));
    action.textContent = "Action";
    action.focus();
    return action;
  });
  await key("Control+k");
  await focus(box);
  await key("Escape");
  assert(await inner.evaluate(el => el.getRootNode().activeElement === el));
  await inner.evaluate(el => el.getRootNode().host.remove());
  await inner.dispose();

  await outside.focus();
  await key("Control+Shift+k");
  await closed();
  await page.evaluate(() => {
    for (const extra of [{ isComposing: true }, { repeat: true }, { ctrlKey: true, metaKey: true }]) {
      document.activeElement.dispatchEvent(new KeyboardEvent("keydown", {
        key: "k", ctrlKey: true, bubbles: true, cancelable: true, ...extra,
      }));
    }
  });
  await closed();
  await key("Control+k");
  await focus(box);
  assert.equal(await listeners(), initial);
  assert(await dialog.evaluate(el => el.matches(":modal") && el.scrollWidth <= el.clientWidth));
  const rect = await dialog.boundingBox();
  assert(rect.x >= 0 && rect.x + rect.width <= width);
  assert(await box.evaluate(el => getComputedStyle(el).outlineStyle === "solid"));
  assert.equal(await page.locator(".workspace-commands").count(), Number(custom));
  if (custom) {
    assert.equal(await page.getByText("Navigation (2)").count(), 1);
    assert.equal(await option("First").locator("small").textContent(), "↵");
  }
  await page.locator("#fixture").evaluate(el => {
    el.style.setProperty("--sc-command-radius", "16px");
    el.style.setProperty("--sc-command-accent", "#223344");
  });
  assert.equal(await dialog.evaluate(el => getComputedStyle(el).borderRadius), "16px");
  assert.equal(await box.evaluate(el => getComputedStyle(el).outlineColor), "rgb(34, 51, 68)");
  const { nodes } = await cdp.send("Accessibility.getFullAXTree");
  for (const [role, name, state] of [
    ["dialog", "명령 팔레트", "modal"], ["combobox", "명령 검색", "focused"],
    ["listbox", "명령 목록"], ["group", "Navigation"], ["option", "First", "selected"],
    ["option", "Locked", "disabled"], ["button", "닫기"],
  ]) {
    const node = nodes.find(n => !n.ignored && n.role.value === role && n.name?.value === name);
    assert(node, role + " " + name);
    if (state) assert(node.properties.some(p => p.name === state && p.value.value === true), state);
  }
  await key("Tab");
  await focus(button);
  await key("Tab");
  await focus(box);
  await key("Shift+Tab");
  await focus(button);
  await key("Shift+Tab");
  await focus(box);
  await box.evaluate(el => {
    el.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    el.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Enter", isComposing: true }));
    el.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
  });
  await option("Locked").click({ force: true });
  assert.deepEqual(await jobs(), []);
  await box.fill("missing");
  await key("Enter");
  assert.deepEqual(await jobs(), []);
  await box.fill(custom ? "STA" : "lph");
  assert.equal(await dialog.getByRole("option").count(), 1);
  await box.fill("");
  await key("ArrowDown");
  assert.equal(await box.getAttribute("aria-activedescendant"), await option("Last").getAttribute("id"));
  await key("ArrowUp");
  assert.equal(await box.getAttribute("aria-activedescendant"), await option("First").getAttribute("id"));
  const probe = await page.evaluateHandle(custom => {
    const frame = document.body.appendChild(document.createElement("iframe"));
    frame.hidden = true;
    const child = frame.contentWindow;
    const failures = { unhandled: 0, overridden: 0 };
    const count = () => { failures.unhandled++; };
    window.addEventListener("unhandledrejection", count);
    child.addEventListener("unhandledrejection", count);
    const sibling = document.getElementById("host-sibling");
    const fail = () => { throw Error("private-filter-error"); };
    window.show(custom, undefined, 0, (command, query) => {
      if (command.id !== "end") return command.id === "start";
      if (query === "throw") fail();
      if (query === "invalid") return "private-filter-value";
      if (query === "async") return Promise.reject(Error("private-filter-async"));
      if (query === "iframe") return child.Promise.reject(Error("private-filter-frame"));
      if (query === "catch") {
        return Object.assign(Promise.resolve(), { catch() { failures.overridden++; fail(); } });
      }
      if (query === "revoked") {
        const { proxy, revoke } = Proxy.revocable({}, {});
        revoke();
        return proxy;
      }
      if (query === "constructor" || query === "species") {
        const broken = { get: fail };
        const property = query === "constructor"
          ? broken : { value: Object.defineProperty({}, Symbol.species, broken) };
        return Object.defineProperty(Promise.resolve(), "constructor", property);
      }
      return false;
    });
    return { failures, sibling, count, frame };
  }, custom);
  for (const query of ["throw", "invalid", "async", "iframe", "catch", "revoked", "constructor", "species"]) {
    await box.fill(query);
    await key("Enter");
    await focus(box);
    assert.equal(await dialog.getByRole("option").count(), 0);
    assert.equal(await box.getAttribute("aria-activedescendant"), null);
    assert.match(await dialog.getByRole("alert").textContent(), /검색어/);
    assert(await probe.evaluate(({ sibling }) => sibling.isConnected));
    assert(!(await page.locator("body").textContent()).includes("private-filter"));
    assert.deepEqual(await jobs(), []);
    await box.fill(custom ? "STA" : "lph");
    assert.equal(await dialog.getByRole("alert").count(), 0);
    assert.equal(await dialog.getByRole("option").count(), 1);
  }
  await key("Enter");
  await key("Enter");
  await show();
  await key("Enter");
  assert.deepEqual(await jobs(), [["first", false]]);
  await page.evaluate(() => window.jobs[0].reject());
  await page.getByRole("alert").waitFor();
  assert(!(await dialog.textContent()).includes("private"));
  await show(undefined, 1);
  assert.equal(await dialog.getByRole("alert").count(), 0);
  assert.deepEqual(await jobs(), [["first", false]]);
  await key("Enter");
  await page.evaluate(() => window.jobs[1].resolve());
  await focus(outside);
  await closed();
  assert.equal(await listeners(), initial + 1);
  assert.deepEqual(await jobs(), [["first", false], ["first", false]]);

  // Synthetic Meta event, independent of the OS keyboard mapping.
  await page.evaluate(() => document.activeElement.dispatchEvent(new KeyboardEvent("keydown", {
    key: "K", metaKey: true, bubbles: true, cancelable: true,
  })));
  await focus(box);
  await key("Escape");
  await focus(outside);
  await show(shortcut);
  await key("Control+k");
  await key("Alt+Shift+j");
  await closed();
  await key("Alt+j");
  await focus(box);
  await option("Last").click();
  await key("Escape");
  await focus(outside);
  await show(false);
  assert.equal(await listeners(), initial);
  await key("Alt+j");
  await key("Control+k");
  await closed();
  await trigger.click();
  await page.evaluate(() => window.jobs[2].resolve());
  await focus(box);
  assert.equal(await box.inputValue(), "");
  await key("Enter");
  await show(false, 1);
  await key("Enter");
  await page.evaluate(() => window.jobs[3].reject());
  assert.equal(await page.getByRole("alert").count(), 0);
  await key("Enter");
  await page.evaluate(() => window.removePalette());
  await page.evaluate(() => window.jobs[4].resolve());
  assert.deepEqual(await jobs(), [
    ["first", false], ["first", false], ["last", true], ["first", true], ["first", true],
  ]);
  const svgLink = page.locator("#svg-link");
  await show();
  await svgLink.focus();
  await key("Control+k");
  await focus(box);
  await key("Escape");
  await focus(svgLink);
  for (const change of ["remove", "disable", "revision", "hide", "replace"]) {
    await show();
    await key("Control+k");
    await focus(box);
    if (change === "hide") await box.fill(custom ? "STA" : "lph");
    await key("Tab");
    await focus(button);
    await page.evaluate(({ custom, change }) => {
      document.addEventListener("focusin", event => {
        if (event.target.getAttribute("role") !== "combobox") throw Error("expected search focus");
        window.show(custom, undefined, change === "revision" ? 1 : 0, change);
      }, { once: true });
    }, { custom, change });
    await option("First").click();
    if (change === "replace") {
      assert.deepEqual((await jobs()).slice(5), [["new-first", false]]);
      await page.evaluate(() => window.jobs[5].resolve());
    } else {
      await focus(box);
      assert.equal((await jobs()).length, 5);
      await key("Escape");
    }
    await focus(svgLink);
  }
  await show();
  await key("Control+k");
  await focus(box);
  await key("Enter");
  await page.evaluate(custom => window.show(custom, undefined, 0, undefined, true), custom);
  await closed();
  assert.deepEqual((await jobs()).slice(6), [["first", true]]);
  await show();
  await focus(box);
  await page.evaluate(() => window.jobs[6].resolve());
  await focus(box);
  assert.equal(await dialog.getByRole("listbox").getAttribute("aria-busy"), "false");
  assert.equal(await option("First").getAttribute("aria-disabled"), "false");
  await option("First").click();
  assert.deepEqual((await jobs()).slice(6), [["first", true], ["first", false]]);
  await page.evaluate(() => window.jobs[7].resolve());
  await focus(svgLink);
  for (let i = 0; i < 3; i++) {
    await show();
    await trigger.focus();
    await key("Enter");
    await focus(box);
    await key("Escape");
    await focus(trigger);
    assert.equal(await listeners(), initial + 1);
    await page.evaluate(() => window.removePalette());
    assert.equal(await listeners(), initial);
  }
  await key("Control+k");
  await closed();
  const failures = await probe.evaluate(({ failures, count, frame }) => {
    window.removeEventListener("unhandledrejection", count);
    frame.contentWindow.removeEventListener("unhandledrejection", count);
    frame.remove();
    return failures;
  });
  assert.deepEqual(failures, { unhandled: 0, overridden: 0 });
  await probe.dispose();
  assert.deepEqual(errors, []);
  await page.close();
  console.log(browser.version(), width, custom ? "custom" : "default", "AX, focus, 8 calls, 4 aborts, listener cleanup passed");
}
