// Run from a separate consumer with the validation host's playwright-core.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
async function check(custom, width) {
  const page = await browser.newPage({ reducedMotion: "reduce", viewport: { width, height: 640 } });
  const errors = [];
  page.on("pageerror", () => errors.push("page error"));
  page.on("console", message => {
    if (message.type() === "error") errors.push("console error");
  });
  await page.goto(process.argv[2]);
  await page.waitForFunction(() => document.title === "Passed", undefined, { timeout: 10000 });

  const cdp = await page.context().newCDPSession(page);
  async function tree() {
    const { nodes } = await cdp.send("Accessibility.getFullAXTree");
    return nodes.filter(node => !node.ignored);
  }
  const property = (node, name) => node.properties.find(p => p.name === name)?.value.value;
  const button = name => page.getByRole("button", { name, exact: true });
  const key = value => page.keyboard.press(value);
  async function focused(name) {
    assert(await button(name).evaluate(el => el === document.activeElement), name);
  }

  const layout = page.getByRole("checkbox", { name: "맞춤 배치" });
  if (custom) {
    await layout.focus();
    await key("Space");
    assert(await layout.isChecked());
  }
  await button("다시 불러오기").focus();
  await key("Enter");
  await page.getByText("동기화 대기 중 (2)").waitFor();
  const nodes = await tree();
  const statuses = nodes.filter(node => node.role.value === "status");
  assert.equal(statuses.length, 3);
  assert(statuses.every(status => property(status, "live") === "polite"));
  for (const label of ["저장된 항목이 없습니다", "동기화 대기 중 (2)", "오프라인 상태입니다"]) {
    assert(nodes.some(node => node.role.value === "StaticText" && node.name.value === label));
  }
  const animations = () => page.getByRole("status").filter({ hasText: "동기화 대기 중" })
    .evaluate(el => el.getAnimations({ subtree: true }).length);
  assert.equal(await animations(), 0);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  assert.equal(await animations(), 1);
  await page.emulateMedia({ reducedMotion: "reduce" });
  assert.equal(await animations(), 0);
  await page.locator("#root").evaluate(el => el.style.setProperty("--sc-feedback-radius", "18px"));
  assert.equal(await page.locator(".sync-empty").evaluate(el => getComputedStyle(el).borderRadius), "18px");

  await key("Tab");
  await focused("자세히 보기");
  await key("Enter");
  const search = page.getByRole("searchbox", { name: "검색" });
  const link = page.getByRole("link", { name: "검색으로 이동" });
  async function assertFocus(target) {
    assert(await target.evaluate(el => el === document.activeElement && document.hasFocus()));
  }
  const first = custom ? button("닫기") : search;
  const last = custom ? button("돌아가기") : button("닫기");
  await assertFocus(first);
  const fits = el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth;
  assert(await page.getByRole("dialog").evaluate(fits));
  const modalTree = await tree();
  const dialog = modalTree.find(node => node.role.value === "dialog");
  assert.equal(dialog.name.value, "동기화 상태");
  assert.equal(property(dialog, "modal"), true);
  assert(!modalTree.some(node => node.name?.value === "요청 취소"));
  await key("Shift+Tab");
  await assertFocus(last);
  await key("Tab");
  await assertFocus(first);
  if (custom) await key("Tab");
  await assertFocus(search);
  for (const target of [link, button("돌아가기"), button("닫기"), search]) {
    await key("Tab");
    await assertFocus(target);
  }
  // Same anchor, now a real link. Tab boundaries must update while open.
  const section = page.getByText("현재 섹션", { exact: true });
  await section.evaluate(el => el.setAttribute("href", "#details"));
  await key("Shift+Tab");
  await assertFocus(section);
  await key("Shift+Tab");
  await focused("닫기");
  await key("Tab");
  await assertFocus(section);
  await key("Escape");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await focused("자세히 보기");

  await key("Tab");
  for (const choice of ["Enter", "Escape", "Space"]) {
    await focused("요청 취소");
    await key("Enter");
    await focused("취소");
    const confirmation = (await tree()).find(node => node.role.value === "dialog");
    assert.equal(confirmation.name.value, "요청을 취소할까요?");
    assert.equal(confirmation.description.value, "대기 중인 요청을 모두 지웁니다.");
    const cancel = await button("취소").boundingBox();
    const confirm = await button("확인").boundingBox();
    assert.equal(confirm.y >= cancel.y + cancel.height, custom);
    assert(await page.getByRole("dialog").evaluate(fits));
    await key("Shift+Tab");
    await focused("확인");
    await key("Tab");
    await focused("취소");
    if (choice === "Space") {
      await key("Tab");
      await focused("확인");
    }
    await key(choice);
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    await focused("요청 취소");
    assert.equal(await page.getByText("취소했습니다", { exact: true }).count(), choice === "Space" ? 1 : 0);
  }
  const toastTree = await tree();
  assert(toastTree.some(node => node.name?.value === "취소했습니다" && node.role.value === "StaticText"));
  assert(toastTree.some(node => property(node, "live") === "polite" &&
    property(node, "relevant") === "additions" && property(node, "atomic") === false));
  assert.equal(await page.getByText("처리 완료").count(), custom ? 1 : 0);
  await key("Tab");
  await focused("알림 닫기 취소했습니다");
  await key("Enter");
  assert.equal(await page.getByText("취소했습니다").count(), 0);
  await focused("요청 취소");
  await key("Shift+Tab");
  await focused("자세히 보기");
  // Dismissing one of several notices should not lose the original return target.
  await key("Tab");
  for (let i = 0; i < 2; i++) {
    await focused("요청 취소");
    await key("Enter");
    await key("Tab");
    await key("Space");
    await page.getByRole("dialog").waitFor({ state: "hidden" });
  }
  const notices = button("알림 닫기 취소했습니다");
  assert.equal(await notices.count(), 2);
  await key("Tab");
  await assertFocus(notices.first());
  assert(await notices.first().evaluate(el => el.matches(":focus-visible") && getComputedStyle(el).outlineStyle !== "none"));
  assert(await notices.first().evaluate(fits));
  // Change the wrapper without moving focus to the checkbox.
  await layout.evaluate(el => el.click());
  assert.equal(await page.getByText("처리 완료").count(), custom ? 0 : 2);
  await assertFocus(notices.first());
  await layout.evaluate(el => el.click());
  await assertFocus(notices.first());
  await key("Enter");
  await focused("알림 닫기 취소했습니다");
  await key("Enter");
  await focused("요청 취소");
  assert.deepEqual(errors, []);
  await page.close();
  console.log(browser.version(), { custom, width }, "keyboard, accessibility tree, theme and reduced motion passed");
}

try {
  for (const width of [1280, 320]) {
    await check(false, width);
    await check(true, width);
  }
} finally {
  await browser.close();
}
