import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright-core";
import { start, stop } from "./fixture.mjs";

const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const plan = Buffer.from("유리 공방 이용 계획\n");
const receipt = { bytes: plan.length, sha256: hash(plan), attempt: 2 };
const expected = {
  room: "B2", period: { start: "2030-06-02", end: "2030-06-03" },
  equipment: true, details: "조명", attachment: receipt,
};
const external = process.argv[2];
if (external) assert.match(external, /^http:\/\/127\.0\.0\.1:\d+$/);
const server = external ? null : await start();
const origin = external ?? "http://127.0.0.1:" + server.address().port;
const headers = { "X-Intake": "fixture", Connection: "close" };

async function stats() {
  return (await fetch(origin + "/stats", { method: "POST", headers })).json();
}
async function waitFor(test) {
  const end = Date.now() + 5000;
  while (!test(await stats())) {
    assert(Date.now() < end, "fixture timeout: " + test);
    await delay(15);
  }
}

async function exercise(browser, custom, keyboard) {
  const page = await browser.newPage({
    viewport: { width: keyboard ? 360 : 1140, height: 840 },
    timezoneId: keyboard ? "Asia/Seoul" : "America/New_York",
  });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", error => errors.push(error));
  page.on("request", request => assert.equal(new URL(request.url()).origin, origin));
  // Delay selected real responses. In the late-result cases the transport
  // observes abort but deliberately completes its underlying HTTP request.
  await page.addInitScript(() => {
    const send = window.fetch;
    window.gates = [];
    window.focused = [];
    document.addEventListener("focusin", event => {
      if (event.target.tagName === "H2") window.focused.push(event.target.innerText);
    });
    window.fetch = async (path, init) => {
      const gate = window.gate;
      if (!gate || gate.path !== path || gate.started) return send(path, init);
      gate.started = true;
      window.gates.push(gate);
      init.signal.addEventListener("abort", () => { gate.aborted = true; }, { once: true });
      try {
        const response = await send(path, {
          ...init, signal: gate.ignore ? undefined : init.signal,
          headers: { ...init.headers, "X-Hold": "yes" },
        });
        const read = response.json.bind(response);
        response.json = async () => {
          const data = await read();
          gate.parsed = true;
          gate.done = true;
          return data;
        };
        return response;
      } catch (error) {
        gate.done = true;
        throw error;
      }
    };
  });
  const hold = (path, ignore = false) =>
    page.evaluate(gate => { window.gate = gate; }, { path, ignore });
  const held = () => waitFor(s => s.held === 1);
  async function release(aborted) {
    await (await fetch(origin + "/release", { method: "POST", headers })).json();
    await page.waitForFunction(() => window.gate.parsed && window.gates.every(g => g.done));
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await page.evaluate(() => !!window.gate.aborted), aborted);
  }
  const role = (type, name) => page.getByRole(type, { name, exact: typeof name === "string" });
  const button = name => role("button", name);
  const press = key => page.keyboard.press(key);
  async function reach(target) {
    await target.waitFor();
    for (let n = 0; n < 30; n++) {
      if (await target.evaluate(node => node === document.activeElement)) return;
      await press("Tab");
    }
    assert.fail("Tab cannot reach " + target);
  }
  async function activate(target) {
    if (keyboard) {
      await reach(target);
      await press("Enter");
    } else await target.click();
  }
  async function step(label) {
    await page.locator("h2:focus").filter({ hasText: label }).waitFor();
    assert.match(await page.locator('[aria-current="step"]').innerText(), new RegExp(label));
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  const combo = role("combobox", "공간 검색");
  const equipment = role("checkbox", "장비도 대여합니다");
  const next = button("다음");
  const picker = page.getByLabel("계획서 선택");
  const list = role("list", "첨부 목록");
  const status = text => list.getByText(text, { exact: false }).first().waitFor();
  const error = () => page.locator('[role="alert"]:focus').waitFor();
  // Compare each submitted request, not just what the review step displays.
  const initial = await stats();
  await page.goto(origin + (custom ? "/custom" : "/"));
  await combo.waitFor();
  const calendar = button(/사용 기간/);
  assert.equal(await combo.evaluate(input => !!(input.compareDocumentPosition(
    [...document.querySelectorAll("button")].find(node => node.textContent.includes("사용 기간"))
  ) & Node.DOCUMENT_POSITION_PRECEDING)), custom);

  await activate(next);
  await error();
  if (keyboard) await reach(combo);
  await hold("/rooms", true);
  await combo.fill("나무");
  await held();
  await combo.fill("유리");
  const glass = role("option", "유리 공방");
  await glass.waitFor();
  await release(true);
  assert.equal(await page.getByRole("option").count(), 1);
  if (keyboard) {
    await press("ArrowDown");
    assert.equal(await combo.getAttribute("aria-activedescendant"), await glass.getAttribute("id"));
    await press("Enter");
  } else await glass.click();

  await activate(calendar);
  const day = n => button(new RegExp("2030년 6월 " + n + "일"));
  await day(2).waitFor();
  if (keyboard) {
    await page.locator('[role=grid] :focus').waitFor();
    // Focus may initially be anywhere within June, depending on the host clock.
    for (let i = 0; i < 30 && !await day(1).evaluate(node => node === document.activeElement); i++) {
      await press("ArrowLeft");
    }
    assert(await day(1).evaluate(node => node === document.activeElement));
    await press("ArrowRight");
    await press("Enter");
    await press("ArrowRight");
    await press("Enter");
  } else {
    await day(2).click();
    await day(3).click();
  }
  for (const n of [2, 3]) assert.equal(await day(n).getAttribute("aria-pressed"), "true");
  await activate(button("적용"));
  assert(await calendar.evaluate(node => node === document.activeElement));

  // A server-side rejection leaves focus on the error and permits correction.
  await combo.fill("정비실");
  await role("option", "정비실").waitFor();
  if (keyboard) { await press("ArrowDown"); await press("Enter"); }
  else await role("option", "정비실").click();
  await hold("/available");
  if (keyboard) { await activate(next); await press("Enter"); }
  else await next.dblclick();
  await held();
  assert(await next.isDisabled());
  await release(false);
  await error();
  assert.equal((await stats()).available - initial.available, 1);
  await combo.fill("유리");
  await glass.waitFor();
  if (keyboard) { await press("ArrowDown"); await press("Enter"); }
  else await glass.click();

  // A semantic change at the same step ID must invalidate an outstanding check.
  await hold("/available", true);
  await activate(next);
  await held();
  if (keyboard) { await reach(equipment); await press("Space"); }
  else await equipment.check();
  await release(true);
  await role("heading", /1. 공간과 기간/).waitFor();
  assert.equal(await page.locator('[aria-current="step"]').count(), 1);
  assert.equal(await page.getByRole("progressbar").getAttribute("value"), "0");
  await hold("/available");
  await activate(next);
  await held();
  await activate(button("신청 안내"));
  await activate(button("신청 안내"));
  assert(await next.isDisabled());
  await next.evaluate(node => node.click());
  await release(false);
  await step("장비 대여");
  assert.equal((await stats()).available - initial.available, 3);
  await activate(next);
  await error();
  const details = page.getByLabel("대여 장비 (필수)");
  await details.fill("조명");
  await activate(next);
  await step("계획서");

  async function file(name, buffer, mimeType = "text/plain") {
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), activate(picker)]);
    await chooser.setFiles({ name, buffer, mimeType });
  }
  await file("broken.txt", Buffer.from([255]));
  await status("전송 실패");
  await activate(next);
  await error();
  await activate(button("첨부 제거"));
  assert(await picker.evaluate(node => node === document.activeElement));
  await hold("/receive", true);
  await file("plan.txt", plan);
  await held();
  for (const [name, bytes, message] of [
    ["wrong.pdf", plan, "일반 텍스트(.txt) 파일만"], ["empty.txt", Buffer.alloc(0), "빈 파일"],
    ["large.txt", Buffer.alloc(4097), "4096 B를 초과"],
  ]) {
    await file(name, bytes);
    await page.getByRole("alert").filter({ hasText: message }).waitFor();
    assert.match(await list.innerText(), /plan.txt .*1차 .*전송 중/);
  }
  assert.equal((await stats()).receive - initial.receive, 2);
  async function repeatAction(name) {
    if (!keyboard) return button(name).dblclick({ delay: 60 });
    await reach(button(name));
    await page.keyboard.down("Enter");
    if (name === "전송 취소") await delay(550);
    await page.keyboard.down("Enter");
    await page.keyboard.up("Enter");
  }
  await repeatAction("전송 취소");
  await status("취소됨");
  assert(await button("재시도").evaluate(node => node === document.activeElement));
  assert.equal((await stats()).receive - initial.receive, 2);
  const retry = page.waitForResponse(response => response.url().endsWith("/receive") &&
    response.request().headers()["x-attempt"] === "2");
  await repeatAction("재시도");
  await waitFor(s => s.active === 2 && s.receivingSockets === 2);
  assert.deepEqual(await (await retry).json(), receipt);
  await status("수신 완료");
  await held();
  await release(true);
  assert.match(await list.innerText(), /2차 .*수신 완료/);
  assert.equal((await stats()).receive - initial.receive, 3);
  assert.equal(await list.locator("code").innerText(), receipt.sha256);

  await activate(button("이전"));
  await step("장비 대여");
  assert.equal(await details.inputValue(), "조명");
  await activate(button("이전"));
  await step("공간과 기간");
  assert(await equipment.isChecked());
  assert.match(await calendar.innerText(), /2030/);
  await button(/유리 공방/).waitFor();
  if (keyboard) { await reach(equipment); await press("Space"); }
  else await equipment.uncheck();
  assert.equal(await button(/장비 대여/).count(), 0);
  if (keyboard) await press("Space");
  else await equipment.check();
  await activate(button(/최종 확인/));
  await step("최종 확인");
  assert.equal(await page.locator("code").innerText(), receipt.sha256);
  const confirm = role("checkbox", "신청 내용을 확인했습니다 (필수)");
  async function approve() {
    assert(!await confirm.isChecked());
    if (keyboard) { await reach(confirm); await press("Space"); }
    else await confirm.check();
  }
  await approve();
  await activate(button("이전"));
  await step("계획서");
  await status("수신 완료");
  await activate(next);
  await step("최종 확인");
  const submit = button("신청 제출");
  await activate(submit);
  await error();
  assert.equal((await stats()).submit, initial.submit);
  await approve();
  await hold("/submit");
  const sent = page.waitForResponse(origin + "/submit");
  await activate(submit);
  await held();
  assert.equal(await submit.count(), 0);
  await press("Enter");
  await release(false);
  const response = await sent;
  assert.deepEqual(response.request().postDataJSON(), expected);
  assert.equal((await response.json()).sha256, hash(Buffer.from(JSON.stringify(expected))));
  await page.locator("h2:focus").filter({ hasText: "접수됐습니다" }).waitFor();
  assert.deepEqual(await page.evaluate(() => window.focused.slice(-2)), ["제출 중", "신청이 접수됐습니다"]);
  const final = await stats();
  assert.equal(final.submit - initial.submit, 1);
  assert.equal(final.peak, 2);
  assert.equal(final.active, 0);
  // Real aborts without the deliberately non-cooperative transport.
  await button("신청 닫기").click();
  await button("새 신청").click();
  await combo.waitFor();
  await hold("/rooms");
  await combo.fill("정비");
  await held();
  async function leave() {
    const route = await page.evaluate(() => window.gate.path.slice(1));
    const before = await stats();
    await button("신청 닫기").click();
    await waitFor(s => s.closed > before.closed && !s.held && !s.active &&
      s.interrupted[route] === before.interrupted[route] + 1);
    await page.waitForFunction(() => window.gate.aborted && window.gate.done);
    assert.equal(await page.getByRole("alert").count(), 0);
    assert.equal((await stats()).submit, before.submit);
  }
  await leave();

  async function startWithoutEquipment() {
    await button("새 신청").click();
    await combo.fill("나무");
    await role("option", "나무 공방").click();
    await calendar.click();
    await day(2).click();
    await day(3).click();
    await button("적용").click();
  }
  await startWithoutEquipment();
  await hold("/available");
  await next.click();
  await held();
  await leave();
  await startWithoutEquipment();
  await next.click();
  await step("계획서");
  await hold("/receive");
  await picker.setInputFiles({ name: "first.txt", mimeType: "text/plain", buffer: plan });
  await held();
  const before = await stats();
  await page.locator(".drop").evaluate(zone => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File(["replaced"], "new.txt", { type: "text/plain" }));
    zone.dispatchEvent(new DragEvent("drop", { bubbles: true, dataTransfer }));
  });
  await status("수신 완료");
  await waitFor(s => s.interrupted.receive === before.interrupted.receive + 1);
  assert.match(await list.innerText(), /new.txt/);
  assert.equal(await list.locator("code").innerText(), hash("replaced"));
  // Two unsettled attempts occupy both slots, even after logical cancellation.
  await hold("/receive", true);
  await picker.setInputFiles({ name: "queue.txt", mimeType: "text/plain", buffer: plan });
  await held();
  await button("전송 취소").click();
  await hold("/receive", true);
  await button("재시도").click();
  await waitFor(s => s.held === 2 && s.receivingSockets === 2);
  await button("전송 취소").click();
  const full = await stats();
  await button("재시도").click();
  await status("대기 중");
  assert.equal((await stats()).receive, full.receive);
  await release(true);
  await status("수신 완료");
  assert.match(await list.innerText(), /3차 .*수신 완료/);
  assert.equal((await stats()).receive, full.receive + 1);
  await hold("/receive");
  await picker.setInputFiles({ name: "leave.txt", mimeType: "text/plain", buffer: plan });
  await held();
  await leave();
  await startWithoutEquipment();
  await next.click();
  await picker.setInputFiles({ name: "exit.txt", mimeType: "text/plain", buffer: plan });
  await status("수신 완료");
  await next.click();
  await confirm.check();
  await hold("/submit");
  await submit.click();
  await held();
  await leave();
  await button("새 신청").click();
  await combo.waitFor();
  assert.equal((await stats()).submit, final.submit + 1);
  assert.equal(await page.getByText(/접수됐습니다|접수 여부|제출 중/).count(), 0);
  assert.deepEqual(errors, []);
  console.log(custom ? "custom" : "default", keyboard ? "keyboard" : "pointer",
    "checks", final.available - initial.available, "received 3, submitted once", receipt.sha256,
    "replacement and exit verified");
  await page.close();
}

// No transport instrumentation. Repeat the physical click across the step change.
async function doubleClickReview(browser, custom, width, equipment) {
  const page = await browser.newPage({ viewport: { width, height: 880 }, timezoneId: "Asia/Seoul" });
  page.setDefaultTimeout(5000);
  const button = name => page.getByRole("button", { name, exact: typeof name === "string" });
  const next = button("다음");
  const before = await stats();
  await page.goto(origin + (custom ? "/custom" : "/"));
  await page.getByRole("combobox").fill("유리");
  await page.getByRole("option", { name: "유리 공방" }).click();
  await button(/사용 기간/).click();
  for (const n of [2, 3]) await button(new RegExp("2030년 6월 " + n + "일")).click();
  await button("적용").click();
  if (equipment) await page.getByRole("checkbox").check();
  await next.click();
  if (equipment) {
    await page.getByLabel("대여 장비 (필수)").fill("조명");
    await next.click();
  }
  await page.getByLabel("계획서 선택").setInputFiles({
    name: "plan.txt", mimeType: "text/plain", buffer: plan,
  });
  await page.getByText(/수신 완료/).first().waitFor();
  await next.dblclick({ delay: 60 });
  await page.locator("h2:focus").filter({ hasText: "최종 확인" }).waitFor();
  const confirm = page.getByRole("checkbox", { name: /신청 내용을 확인/ });
  assert(!await confirm.isChecked());
  assert.equal((await stats()).submit, before.submit);
  await confirm.check();
  const sent = page.waitForResponse(origin + "/submit");
  await button("신청 제출").dblclick({ delay: 60 });
  const response = await sent;
  assert.equal(response.status(), 200);
  assert.deepEqual(response.request().postDataJSON(), {
    ...expected, equipment, details: equipment ? "조명" : null, attachment: { ...receipt, attempt: 1 },
  });
  await page.getByText("신청이 접수됐습니다").waitFor();
  assert.equal((await stats()).submit, before.submit + 1);
  await page.close();
  console.log("double click", { custom, width, equipment }, "before confirmation 0, after 1");
}

async function boundaries() {
  const search = data => fetch(origin + "/rooms", {
    method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify(data),
  });
  for (const data of [{}, null, { query: ["나무"] }, { query: 0 }, { query: null }]) {
    assert.equal((await search(data)).status, 422);
  }
  assert.equal((await (await search({ query: "" })).json()).length, 3);
  const receive = (body, type = "text/plain", access = headers) => fetch(origin + "/receive", {
    method: "POST", headers: { ...access, "X-Attempt": "1", "Content-Type": type }, body,
  });
  for (const length of [1, 4096]) {
    const bytes = Buffer.alloc(length, 65);
    assert.deepEqual(await (await receive(bytes)).json(),
      { bytes: length, sha256: hash(bytes), attempt: 1 });
  }
  assert.equal((await receive(plan, "text/plain", {})).status, 403);
  assert.equal((await receive(plan, "text/plain", { ...headers, Origin: "http://example.invalid" })).status, 403);
  assert.equal((await receive(plan, "image/png")).status, 422);
  assert.equal((await receive(Buffer.alloc(0))).status, 422);
  assert.equal((await receive(Buffer.alloc(1))).status, 422);
  assert.equal((await receive(Buffer.alloc(4097, 65))).status, 413);
  console.log("direct receipt limits, access, MIME and content verified");
}

async function run() {
  for (const asset of ["index.html", "main.css", "main.js", "licenses.txt"]) {
    const response = await fetch(origin + "/" + (asset === "index.html" ? "" : asset), { headers });
    const body = Buffer.from(await response.arrayBuffer());
    assert.equal(hash(body), hash(readFileSync("dist/" + asset)));
    if (asset === "licenses.txt") {
      assert.equal(hash(body.subarray(0, 31710)), "625ef08defef3bedc5987c4702f955bc0dd9d62659ea487b4416f0bcb221749a");
    }
  }
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    console.log("Chrome", browser.version());
    for (const custom of [false, true]) {
      for (const keyboard of [false, true]) await exercise(browser, custom, keyboard);
    }
    for (const custom of [false, true]) {
      for (const width of [360, 1024, 1140]) {
        for (const equipment of [false, true]) await doubleClickReview(browser, custom, width, equipment);
      }
    }
    await boundaries();
    const result = await stats();
    assert.equal(result.active + result.held + result.receivingSockets, 0);
    assert.equal(result.peak, 2);
    console.log(result);
  } finally {
    await browser.close();
  }
}

try {
  await run();
} finally {
  if (server) await stop(server);
}
