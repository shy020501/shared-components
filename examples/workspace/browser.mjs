import assert from "node:assert/strict";
import { once } from "node:events";
import { chromium } from "playwright-core";

const given = process.argv[2];
let app, browser;
try {
  if (!given) {
    const { server } = await import("./serve.mjs");
    app = server().listen(0, "127.0.0.1");
    await once(app, "listening");
  }
  const origin = given ?? "http://127.0.0.1:" + app.address().port;
  assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  console.log("Chrome", browser.version());
  for (const width of [1280, 320]) await exercise(origin, width);
} finally {
  app?.close();
  await browser?.close();
}

async function exercise(origin, width) {
  const context = await browser.newContext({ viewport: { width, height: 1080 }, hasTouch: true });
  const errors = [];
  context.on("page", page => {
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", msg => { if (msg.type() === "error") errors.push(msg.text()); });
    page.on("response", res => { if (!res.ok()) errors.push(String(res.status())); });
  });
  await context.addInitScript(() => {
    const create = URL.createObjectURL, revoke = URL.revokeObjectURL;
    const live = new Set();
    window.audit = { live, made: 0, freed: 0 };
    URL.createObjectURL = blob => {
      const url = create(blob);
      live.add(url);
      window.audit.made++;
      return url;
    };
    URL.revokeObjectURL = url => {
      if (!live.delete(url)) throw Error("Unowned or duplicate revoke");
      window.audit.freed++;
      revoke(url);
    };
    const match = window.matchMedia.bind(window);
    window.matchMedia = query => {
      const media = match(query);
      if (query === "(max-width: 42rem)") window.audit.size = media;
      return media;
    };
  });
  const page = await context.newPage();
  page.setDefaultTimeout(4000);
  const cdp = await context.newCDPSession(page);
  // CDP also exposes the driver's isolated-world listeners after navigation.
  const scripts = new Set();
  cdp.on("Debugger.scriptParsed", ({ scriptId, url }) => {
    if (url === origin + "/main.js") scripts.add(scriptId);
  });
  await cdp.send("Debugger.enable");
  const url = origin + "/?keep=x&keep=y#board";
  const role = (role, name) => page.getByRole(role, { name, exact: true });
  const button = name => role("button", name);
  const tree = name => role("treeitem", name);
  const press = key => page.keyboard.press(key);
  const frame = () => page.evaluate(() => new Promise(resolve =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  const focus = async locator => assert(await locator.evaluate(el => el === document.activeElement));
  const checkAddress = async (cards, asset) => {
    const current = new URL(page.url());
    assert.deepEqual(current.searchParams.getAll("keep"), ["x", "y"]);
    assert.equal(current.hash, "#board");
    assert.equal(current.searchParams.get("cards"), cards);
    assert.equal(current.searchParams.get("asset"), asset);
    assert.equal(await page.evaluate(() => history.state?.marker), 7);
  };
  const status = text => page.getByRole("status").filter({ hasText: text }).waitFor();
  const live = async count => assert.equal(await page.evaluate(() => window.audit.live.size), count);
  const listeners = async () => {
    const result = [];
    for (const expression of ["window", "document", "document.body", "audit.size"]) {
      const { result: { objectId } } = await cdp.send("Runtime.evaluate", { expression });
      const { listeners } = await cdp.send("DOMDebugger.getEventListeners", { objectId });
      result.push(...listeners.filter(item => scripts.has(item.scriptId))
        .map(item => expression + "." + item.type));
      await cdp.send("Runtime.releaseObject", { objectId });
    }
    return result.sort();
  };
  const cover = "표지.png", sound = "시그널.wav", memo = "초안.txt";
  await page.goto(url);
  await page.evaluate(() => history.replaceState({ marker: 7 }, ""));
  await status("미리보기 준비 완료");
  assert(await page.locator("img").evaluate(img => img.naturalWidth > 0));
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const open = await listeners();
  assert.equal(open.filter(name => name === "window.popstate").length, 1);
  assert(open.includes("audit.size.change") && open.includes("document.keydown"));
  await live(1);

  const search = role("searchbox", "파일 찾기");
  await search.fill("시그널");
  await press("Control+k");
  await focus(search);
  assert.equal(await page.getByRole("dialog").count(), 0);
  assert.equal(await tree(memo).count(), 0);
  await search.fill("");
  await tree("여름 앨범").press("Enter");
  await page.getByText("폴더 안에서 미리 볼 파일을 선택하세요.").waitFor();
  await live(0);
  await press("ArrowLeft");
  assert.equal(await tree(cover).count(), 0);
  await press("ArrowRight");
  await press("ArrowRight");
  await focus(tree(cover));
  await press("ArrowDown");
  await press("Enter");
  await focus(tree(sound));
  await status("미리보기 준비 완료");
  await checkAddress(null, "sound");
  await live(1);
  const player = await page.locator("audio").elementHandle();
  await player.evaluate(el => el.play());
  assert(await player.evaluate(el => !el.paused));
  await tree(memo).tap();
  await status("지원하지 않습니다");
  assert(await player.evaluate(el => el.paused && !el.hasAttribute("src") && !el.isConnected));
  await live(0);
  await checkAddress(null, "memo");

  await press("Control+k");
  const command = role("combobox", "명령 검색");
  await command.waitFor();
  await focus(command);
  await press("Escape");
  await focus(tree(memo));
  await button("명령 열기").click();
  await command.fill("sound");
  await press("Enter");
  await status("미리보기 준비 완료");
  await focus(button("명령 열기"));
  await checkAddress(null, "sound");
  assert.equal(await tree(sound).getAttribute("aria-selected"), "true");

  const separator = role("separator", "파일 크기");
  const size = async percent => {
    await page.getByText("파일 " + percent + "% · 미리보기 " + (100 - percent) + "%").waitFor();
    await frame();
    assert.equal(Number(await separator.getAttribute("aria-valuenow")), percent);
  };
  await size(30);
  await separator.press(width === 320 ? "ArrowDown" : "ArrowRight");
  await size(35);
  await button("파일 접기").click();
  await size(0);
  await page.reload();
  await button("파일 펼치기").click();
  await size(50);
  await separator.press(width === 320 ? "ArrowUp" : "ArrowLeft");
  await size(45);
  await button("파일 접기").click();
  await page.reload();
  await size(0);
  await button("저장한 비율로 펼치기").tap();
  await size(45);
  await page.reload();
  await size(45);
  console.log(width, "tree, media, command, panel 30→35→0→50 and 45→0→45 passed");

  const order = async (first, second) => {
    for (const [group, expected] of [["제작 중", first], ["검토 중", second]]) {
      assert.deepEqual(await role("list", group).getByRole("article").allTextContents(), expected);
      await page.locator(".summary").getByText(group + " " + expected.length).waitFor();
    }
  };
  const point = async locator => {
    const { x, y, width, height } = await locator.boundingBox();
    return { x: x + width / 2, y: y + height / 2 };
  };
  const touch = (type, point) => cdp.send("Input.dispatchTouchEvent",
    { type: "touch" + type, touchPoints: point ? [point] : [] });
  for (const pointer of ["mouse", "touch"]) {
    for (const cancel of pointer === "touch" ? [true, false] : [false]) {
      await separator.scrollIntoViewIfNeeded();
      const grip = await point(separator);
      const before = Number(await separator.getAttribute("aria-valuenow"));
      const end = width === 320
        ? { ...grip, y: grip.y + (pointer === "touch" && !cancel ? 30 : 22) }
        : { ...grip, x: grip.x + (pointer === "mouse" ? 48 : 33) };
      if (pointer === "touch") {
        await touch("Start", grip);
        await touch("Move", end);
      } else {
        await page.mouse.move(grip.x, grip.y);
        await page.mouse.down();
      }
      await press("Control+k");
      await frame();
      assert.equal(await page.getByRole("dialog").count(), 0);
      await focus(separator);
      if (pointer === "touch") await touch(cancel ? "Cancel" : "End");
      else {
        await page.mouse.move(end.x, end.y);
        await page.mouse.up();
      }
      await frame();
      await focus(separator);
      const changed = await separator.getAttribute("aria-valuenow");
      if (!cancel) assert(Number(changed) > before);
      await press("Control+k");
      await command.waitFor();
      await focus(command);
      await press("Escape");
      await focus(separator);
      await page.reload();
      await frame();
      assert.equal(await separator.getAttribute("aria-valuenow"), changed);
      console.log(width, pointer, cancel ? "cancel" : "end", "command interlock passed", changed);
    }
  }
  // Mouse and touch can both be primary and report capture on the same handle.
  for (const owner of ["mouse", "touch"]) {
    await separator.scrollIntoViewIfNeeded();
    const grip = await point(separator);
    const end = width === 320 ? { ...grip, y: grip.y - 40 } : { ...grip, x: grip.x - 40 };
    const before = await separator.getAttribute("aria-valuenow");
    const saved = () => page.evaluate(() => localStorage.getItem("studio.split.v1"));
    const stored = await saved();
    await page.mouse.move(grip.x, grip.y);
    if (owner === "mouse") {
      await page.mouse.down();
      await touch("Start", grip);
      await touch("End");
    } else {
      await touch("Start", grip);
      await page.mouse.down();
      await page.mouse.up();
    }
    await press("Control+k");
    await frame();
    assert.equal(await page.getByRole("dialog").count(), 0, owner + " still resizing");
    await focus(separator);
    assert.equal(await separator.getAttribute("aria-valuenow"), before);
    assert.equal(await saved(), stored);
    if (owner === "mouse") {
      await page.mouse.move(end.x, end.y);
      await page.mouse.up();
    } else {
      await touch("Move", end);
      await touch("End");
    }
    await frame();
    const changed = await separator.getAttribute("aria-valuenow");
    assert(Number(changed) < Number(before));
    assert.notEqual(await saved(), stored);
    await press("Control+k");
    await command.waitFor();
    await focus(command);
    await press("Escape");
    await focus(separator);
    await page.reload();
    await frame();
    assert.equal(await separator.getAttribute("aria-valuenow"), changed);
    console.log(width, owner, "retained resize through overlapping input", before, "→", changed);
  }
  async function drag(input, name, action) {
    const handle = button(name + " 이동");
    const target = action === "sort" ? button(sound + " 이동") : page.getByText("빈 그룹");
    await role("region", "제작 현황").evaluate(el => el.scrollIntoView({ block: "center" }));
    await handle.focus();
    const start = await point(handle);
    if (input === "key") await press("Space");
    if (input === "mouse") {
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
    }
    if (input === "touch") await touch("Start", start);
    await handle.and(page.locator('[aria-pressed="true"]')).waitFor();
    if (input === "key") {
      await press("Control+k");
      assert.equal(await page.getByRole("dialog").count(), 0);
      await press(action === "sort" ? "ArrowDown" : "ArrowRight");
    } else {
      const end = await point(target);
      if (input === "mouse") await page.mouse.move(end.x, end.y, { steps: 4 });
      else await touch("Move", end);
    }
    await status(action === "deny" ? "이동 금지" : action === "sort" ? "제작 중 2번째" : "검토 중 1번째");
    if (action === "cancel" && input !== "touch") await press("Escape");
    else if (input === "key") await press("Space");
    if (input === "mouse") await page.mouse.up();
    if (input === "touch") await touch(action === "cancel" ? "Cancel" : "End");
    await status(action === "cancel" || action === "deny" ? "이동 취소" : "이동 요청");
    await frame();
    await focus(handle);
  }
  for (const input of ["key", "mouse", "touch"]) {
    const length = await page.evaluate(() => history.length);
    for (const action of ["cancel", "deny"]) {
      await drag(input, action === "deny" ? memo : cover, action);
      await order([cover, sound, memo], []);
      await checkAddress(null, "sound");
      assert.equal(await page.evaluate(() => history.length), length);
    }
    await drag(input, cover, "sort");
    await order([sound, cover, memo], []);
    await checkAddress("sound,cover,memo~", "sound");
    await drag(input, cover, "cross");
    await order([sound, memo], [cover]);
    await checkAddress("sound,memo~cover", "sound");
    // A cross-group re-render replaces the focused button on each navigation.
    await page.goBack();
    await order([sound, cover, memo], []);
    await focus(button(cover + " 이동"));
    await page.goForward();
    await order([sound, memo], [cover]);
    await focus(button(cover + " 이동"));
    await press("Control+k");
    await command.waitFor();
    await page.goBack();
    await frame();
    await focus(command);
    await press("Escape");
    await order([sound, cover, memo], []);
    await focus(button(cover + " 이동"));
    await page.goForward();
    await order([sound, memo], [cover]);
    await focus(button(cover + " 이동"));
    const shared = await context.newPage();
    await shared.goto(page.url());
    assert.equal(await shared.getByRole("list", { name: "검토 중" }).textContent(), "이동" + cover);
    assert.equal(await shared.getByRole("treeitem", { name: sound }).getAttribute("aria-selected"), "true");
    await shared.close();
    await page.reload();
    await order([sound, memo], [cover]);
    await page.goBack();
    await order([sound, cover, memo], []);
    await page.goForward();
    await order([sound, memo], [cover]);
    await checkAddress("sound,memo~cover", "sound");
    await page.goBack();
    await page.goBack();
    await order([cover, sound, memo], []);
    await checkAddress(null, "sound");
    console.log(width, input, "cancel/deny/sort/empty[0], copied URL/reload/back/forward passed");
  }

  await tree(cover).click();
  await status("미리보기 준비 완료");
  await checkAddress(null, null);
  await page.goBack();
  await status("미리보기 준비 완료");
  await checkAddress(null, "sound");
  let closed;
  for (let i = 0; i < 3; i++) {
    await frame();
    assert.deepEqual(await listeners(), open);
    const audio = await page.locator("audio").elementHandle();
    await audio.evaluate(el => el.play());
    await button("작업 공간 닫기").click();
    await frame();
    await focus(button("작업 공간 열기"));
    assert(await audio.evaluate(el => el.paused && !el.hasAttribute("src") && !el.isConnected));
    await live(0);
    assert(await page.evaluate(() => audit.made === audit.freed && audit.made > 0));
    const remaining = await listeners();
    // createRoot stays mounted for the open/close button.
    assert.deepEqual(remaining, ["document.selectionchange"]);
    if (closed) assert.deepEqual(remaining, closed);
    closed = remaining;
    await press("Control+k");
    assert.equal(await page.getByRole("dialog").count(), 0);
    await button("작업 공간 열기").click();
    await status("미리보기 준비 완료");
  }
  console.log(width, "3 unmounts, listeners", open, "→", closed, "live URLs 0");
  // Only recover lost focus. Keep the dialog or an unrelated focus target intact.
  await tree("여름 앨범").press("Enter");
  await tree(cover).click();
  await button("확대").focus();
  await page.goBack();
  const folderHint = page.getByText("폴더 안에서 미리 볼 파일을 선택하세요.");
  await folderHint.waitFor();
  await focus(folderHint);
  await press("Tab");
  await focus(button(cover + " 이동"));
  await folderHint.focus();
  await page.goForward();
  await status("미리보기 준비 완료");
  await focus(role("heading", cover));
  await search.focus();
  await page.goBack();
  await folderHint.waitFor();
  await focus(search);
  await page.goForward();
  await status("미리보기 준비 완료");
  await focus(search);
  await button("확대").focus();
  await button("작업 공간 닫기").focus();
  await page.goBack();
  await folderHint.waitFor();
  await focus(button("작업 공간 닫기"));
  await page.goForward();
  await status("미리보기 준비 완료");
  await focus(button("작업 공간 닫기"));
  for (const cancel of ["escape", "touch"]) {
    await tree(memo).click();
    await tree(cover).click();
    await button("확대").focus();
    await press("Control+k");
    await command.waitFor();
    await page.goBack();
    await frame();
    await focus(command);
    if (cancel === "escape") await press("Escape");
    else await button("닫기").tap();
    await status("지원하지 않습니다");
    await frame();
    await focus(role("heading", memo));
  }
  const cards = page.getByRole("article");
  assert.equal(await cards.filter({ hasText: memo }).getAttribute("aria-current"), "true");
  assert.equal(await cards.count(), 3);
  assert.equal(await cards.locator("button, input, select, textarea, a, [tabindex]").count(), 0);
  console.log(width, "noninteractive cards, focus on navigation and modal dismissal passed");
  await page.goto(origin + "/?asset=bad&cards=cover,sound~memo");
  await order([cover, sound, memo], []);
  assert.equal(await tree(cover).getAttribute("aria-selected"), "true");
  await page.evaluate(() => localStorage.setItem("studio.split.v1", '{"current":{"files":-1}}'));
  await page.reload();
  await size(30);
  await button("확대").focus();
  await press("Control+k");
  await command.fill("memo");
  await press("Enter");
  await status("지원하지 않습니다");
  await frame();
  await focus(role("heading", memo));

  await page.evaluate(() => {
    history.pushState = () => { throw Error("test"); };
    Storage.prototype.setItem = () => { throw Error("test"); };
  });
  await tree(cover).click();
  await page.getByText("주소를 변경하지 못했습니다.", { exact: false }).waitFor();
  assert.equal(await tree(memo).getAttribute("aria-selected"), "true");
  await separator.press(width === 320 ? "ArrowDown" : "ArrowRight");
  await size(35);
  await page.getByText("비율을 이 화면에서만 유지합니다.").waitFor();
  await button("명령 열기").click();
  await command.fill("cover");
  await press("Enter");
  await page.getByText("실행하지 못했습니다. 다시 시도하세요.").waitFor();
  await press("Escape");
  await focus(button("명령 열기"));
  console.log(width, "invalid URL, lost opener and denied writes passed");
  await context.close();
  assert.deepEqual(errors, []);
}
