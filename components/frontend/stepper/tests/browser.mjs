// Run in the external consumer with example and test bundles under dist/.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { chromium } from "playwright-core";

const files = new Map();
for (const entry of ["basic", "extended", "commit"]) {
  for (const type of ["css", "js"]) {
    files.set(`/${entry}.${type}`, [type === "css" ? "text/css" : "text/javascript",
      readFileSync(`dist/${entry}.${type}`)]);
  }
  files.set(`/${entry}`, ["text/html", `<!doctype html><html lang="ko"><meta charset="utf-8">
    <link rel="icon" href="data:,"><link rel="stylesheet" href="/${entry}.css">
    <div id="root"></div><script type="module">
      import { verify } from "/${entry}.js";
      await verify();
      document.title = "Passed";
    </script></html>`]);
}
const server = createServer((req, res) => {
  const file = files.get(req.url.split("?")[0]);
  if (!file) return res.writeHead(404).end();
  res.writeHead(200, { "Content-Type": file[0] }).end(file[1]);
});
await new Promise((ok, fail) => server.once("error", fail).listen(0, "127.0.0.1", ok));

async function exercise(browser, width, mode) {
  const page = await browser.newPage({ viewport: { width, height: 740 } });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", msg => { if (msg.type() === "error") errors.push(msg.text()); });
  page.on("requestfailed", req => errors.push(req.url()));
  page.on("response", res => { if (!res.ok()) errors.push(res.status()); });
  const cdp = await page.context().newCDPSession(page);
  const tree = async () => (await cdp.send("Accessibility.getFullAXTree")).nodes.filter(n => !n.ignored);
  const basic = mode === "basic";
  const start = basic ? "이름" : "신청인";
  const extra = basic ? "알림" : "약관";
  const button = name => page.getByRole("button", { name, exact: true });
  const input = page.getByRole("textbox");
  const option = page.getByRole("checkbox");
  const key = value => page.keyboard.press(value);
  const trace = [];

  async function focus(locator) {
    assert(await locator.evaluate(el => el === document.activeElement && document.hasFocus() &&
      getComputedStyle(el).outlineStyle !== "none"), await locator.evaluate(el => [el.textContent, document.activeElement.tagName, getComputedStyle(el).outlineStyle].join(" ")));
  }

  async function inspect(number, name, total, passed, titleFocus = true) {
    const label = `${number}. ${name}`;
    const heading = page.getByRole("heading", { name: label, exact: true });
    await heading.waitFor();
    if (titleFocus) await focus(heading);
    const current = page.locator('[aria-current="step"]');
    assert.equal(await current.count(), 1);
    assert(await current.isDisabled());
    assert.equal(await page.getByRole("progressbar").evaluate(el => el.value), passed / total * 100);
    assert((await page.getByRole("status").textContent()).includes(`${passed}/${total}단계 통과`));
    const nodes = await tree();
    const has = (role, text) => nodes.some(n => n.role.value === role && n.name?.value === text);
    assert(has("heading", label));
    assert(has("button", label + (passed === total ? " 완료" : "")));
    assert(has("progressbar", "진행률"));
    if (mode === "extended") {
      const labels = await page.locator(".application ol strong").allInnerTexts();
      assert.equal(labels.length, total);
      for (const [i, visible] of labels.entries()) {
        assert(has("button", `${i + 1}. ${visible}${i < passed ? " 완료" : ""}`));
      }
    }
    assert(nodes.some(n => n.role.value === "status" &&
      n.properties.some(p => p.name === "live" && p.value.value === "polite")));
    assert.equal(nodes.filter(n => n.role.value === "button" && /^\d+\. .* 완료$/.test(n.name.value)).length, passed);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    trace.push([number, passed, total]);
  }

  try {
    await page.goto(`http://127.0.0.1:${server.address().port}/${mode}`);
    await page.waitForFunction(() => document.title === "Passed");
    await inspect(1, start, 2, 0, false);
    const first = button(`1. ${start}`);
    const second = button("2. 확인");
    const one = await first.boundingBox();
    const two = await second.boundingBox();
    if (basic) assert(one.x < two.x && one.y === two.y);
    else assert(one.y < two.y && one.x === two.x);
    if (mode === "extended") {
      const label = page.locator(".application strong").first();
      assert.equal(await label.textContent(), "신청인");
      assert.equal(await label.evaluate(el => getComputedStyle(el).textDecorationLine), "underline");
      const root = page.locator(".application");
      assert.equal(await root.evaluate(el => getComputedStyle(el).gap), "16px");
      assert.equal(await first.evaluate(el => getComputedStyle(el).backgroundColor), "rgb(22, 78, 120)");
      await root.evaluate(el => {
        el.style.setProperty("--sc-stepper-gap", "11px");
        el.style.setProperty("--sc-stepper-accent", "#334455");
      });
      assert.equal(await root.evaluate(el => getComputedStyle(el).gap), "11px");
      assert.equal(await first.evaluate(el => getComputedStyle(el).backgroundColor), "rgb(51, 68, 85)");
    }
    await option.focus();
    await key("Tab");
    await focus(second);
    await key("Enter");
    const alert = page.getByRole("alert");
    await alert.waitFor();
    await focus(alert);
    assert((await tree()).some(n => n.role.value === "alert"));
    await inspect(1, start, 2, 0, false);
    // Change the host configuration without focusing the checkbox.
    await option.evaluate(el => el.click());
    await alert.waitFor({ state: "detached" });
    await focus(page.getByRole("heading", { name: `1. ${start}` }));
    await option.evaluate(el => el.click());
    await button("2. 확인").waitFor();
    await key("Tab");
    assert(await input.evaluate(el => document.activeElement === el));
    await page.keyboard.insertText("하늘");
    await key("Tab");
    await focus(button("다음"));
    await key("Space");
    await inspect(2, "확인", 2, 1);
    await option.check();
    await inspect(2, extra, 3, 1);
    await option.uncheck();
    await inspect(2, "확인", 2, 1);
    await button("이전").dblclick();
    await inspect(1, start, 2, 0);
    assert.equal(await input.inputValue(), "하늘");
    await option.check();
    await button("3. 확인").click();
    await inspect(3, "확인", 3, 2);
    await button("완료").dblclick();
    await page.getByText("완료 횟수 1").waitFor();
    await inspect(3, "확인", 3, 3);
    assert.equal(await page.locator("button:enabled").count(), 0);
    assert.deepEqual(errors, []);
    console.log(width, mode, JSON.stringify(trace), "completion=1");
    return trace;
  } finally {
    await page.close();
  }
}

async function checkCommitAndFrame(browser) {
  const page = await browser.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", msg => { if (msg.type() === "error") errors.push(msg.text()); });
  try {
    await page.goto(`http://127.0.0.1:${server.address().port}/commit`);
    await page.waitForFunction(() => document.title === "Passed");
    const frame = page.frameLocator("iframe");
    await frame.getByRole("region", { name: "Wizard" }).waitFor();
    await frame.getByRole("progressbar", { name: "Progress" }).waitFor();
    const finish = frame.getByRole("button", { name: "Finish" });
    assert.equal(await finish.textContent(), "Finish");
    await finish.press("Enter");
    const error = frame.getByRole("alert");
    await error.waitFor();
    assert.equal(await error.textContent(), "Cannot finish");
    assert(await error.evaluate(el => el === el.ownerDocument.activeElement &&
      getComputedStyle(el).outlineStyle !== "none"));
    assert.equal(await frame.getByRole("status").textContent(), "1/1 steps passed · Completed");
    assert.deepEqual(errors, []);
    console.log("revision / insertion / unchanged completion / cleanup / Activity / translated iframe focus passed");
  } finally {
    await page.close();
  }
}

let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  await checkCommitAndFrame(browser);
  for (const width of [320, 1280]) {
    const trace = await exercise(browser, width, "basic");
    assert.deepEqual(await exercise(browser, width, "extended"), trace);
    assert.deepEqual(await exercise(browser, width, "extended?direct"), trace);
  }
} finally {
  await browser?.close();
  server.close();
}
