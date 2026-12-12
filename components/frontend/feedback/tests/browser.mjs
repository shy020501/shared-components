// Run from a separate consumer with the validation host's playwright-core.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  const page = await browser.newPage({ reducedMotion: "reduce" });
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
  assert.equal(await page.locator(".sc-feedback-spinner").evaluate(el => getComputedStyle(el).animationName), "none");
  await page.locator("#root").evaluate(el => el.style.setProperty("--sc-feedback-radius", "18px"));
  assert.equal(await page.locator(".sc-feedback-empty").evaluate(el => getComputedStyle(el).borderRadius), "18px");

  await key("Tab");
  await focused("자세히 보기");
  await key("Enter");
  await focused("돌아가기");
  const modalTree = await tree();
  const dialog = modalTree.find(node => node.role.value === "dialog");
  assert.equal(dialog.name.value, "동기화 상태");
  assert.equal(property(dialog, "modal"), true);
  assert(!modalTree.some(node => node.name?.value === "요청 취소"));
  for (const [step, name] of [["Shift+Tab", "닫기"], ["Tab", "돌아가기"], ["Tab", "닫기"]]) {
    await key(step);
    await focused(name);
  }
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
    if (choice === "Space") {
      await key("Tab");
      await focused("확인");
    }
    await key(choice);
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    await focused("요청 취소");
    assert.equal(await page.getByText("취소했습니다", { exact: true }).count(), choice === "Space" ? 1 : 0);
  }
  assert((await tree()).some(node => node.name?.value === "취소했습니다" && node.role.value === "StaticText"));
  await key("Tab");
  await focused("알림 닫기 취소했습니다");
  await key("Enter");
  assert.equal(await page.getByText("취소했습니다").count(), 0);
  assert.deepEqual(errors, []);
  console.log(browser.version(), "keyboard, accessibility tree, theme and reduced motion passed");
} finally {
  await browser.close();
}
