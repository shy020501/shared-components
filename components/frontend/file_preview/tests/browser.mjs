// Run in the isolated consumer described in README.md. Fixtures stay in memory.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { chromium } from "playwright-core";

function fixture(input, codec, format) {
  return execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", input,
    "-threads", "1", ...codec, "-f", format, "pipe:1"]);
}

// The red page distinguishes actual painting from a frame's load event.
function documentBytes() {
  const stream = "1 0 0 rg 0 0 160 160 re f\n";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 160 160] /Resources << >> /Contents 4 0 R >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}endstream`,
  ];
  let pdf = "%PDF-1.4\n";
  let table = "xref\n0 5\n0000000000 65535 f \n";
  objects.forEach((object, index) => {
    table += String(pdf.length).padStart(10, "0") + " 00000 n \n";
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  return Buffer.from(pdf + table + `trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${pdf.length}\n%%EOF\n`);
}

const picture = "color=c=blue:size=160x90:duration=2:rate=10";
const tone = "sine=frequency=440:duration=2";
const png = fixture(picture, ["-frames:v", "1", "-c:v", "png"], "image2pipe");
const files = {
  "/": ["text/html", '<!doctype html><meta charset=utf-8><link rel=icon href="data:,"><link rel=stylesheet href="/main.css"><div id=test-host></div><div id=root></div><script type=module src="/main.js"></script>'],
  "/main.css": ["text/css", readFileSync("main.css")],
  "/main.js": ["text/javascript", readFileSync("main.js")],
  "/image": ["image/png", png],
  "/slow": ["image/png", png],
  "/wrong": ["text/html", "<script>parent.postMessage('unexpected','*')</script>"],
  "/sound": ["audio/wav", fixture(tone, [], "wav")],
  "/song": ["audio/mpeg", fixture(tone, ["-c:a", "libmp3lame"], "mp3")],
  "/clip": ["video/webm", fixture(picture, ["-c:v", "libvpx"], "webm")],
  "/movie": ["video/mp4", fixture(picture, ["-c:v", "libx264", "-bf", "0", "-movflags", "frag_keyframe+empty_moov"], "mp4")],
  "/page": ["application/pdf", documentBytes()],
};
const requests = [];
let other;
async function listen() {
  const server = createServer((req, res) => {
    const path = new URL(req.url, "http://127.0.0.1").pathname;
    requests.push(path);
    if (path.startsWith("/redirect")) {
      const prefix = path.endsWith("other") ? other : "";
      return res.writeHead(302, { Location: prefix + "/wrong" }).end();
    }
    const [type, body] = files[path];
    const finish = () => res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-store" }).end(body);
    if (path === "/slow") setTimeout(finish, 400);
    else finish();
  });
  await new Promise((ok, fail) => server.once("error", fail).listen(0, "127.0.0.1", ok));
  return { server, url: "http://127.0.0.1:" + server.address().port };
}

async function redPage(page) {
  const frame = page.locator("iframe");
  await frame.waitFor();
  for (let i = 0; i < 40; i++) {
    const data = (await frame.screenshot()).toString("base64");
    const red = await page.evaluate(async base64 => {
      const image = new Image();
      image.src = "data:image/png;base64," + base64;
      await image.decode();
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");
      ctx.drawImage(image, 0, 0, 100, 100);
      const pixels = ctx.getImageData(0, 0, 100, 100).data;
      let count = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i] > 230 && pixels[i + 1] < 20 && pixels[i + 2] < 20) count++;
      }
      return count;
    }, data);
    if (red > 100) return red;
    await page.waitForTimeout(100);
  }
  assert.fail("PDF page was not painted");
}

async function checkReconnections(page, custom) {
  // Use a fresh page so the original lifetime and request assertions remain exact.
  await page.reload();
  await page.waitForFunction(() => window.show);
  await page.evaluate(([custom, png, pdf]) => {
    document.documentElement.lang = "en";
    const frame = document.createElement("iframe");
    document.body.append(frame);
    const bytes = base64 => Uint8Array.from(atob(base64), ch => ch.charCodeAt(0));
    window.photo = new frame.contentWindow.File([bytes(png)], "image", { type: "image/png" });
    window.paper = new frame.contentWindow.Blob([bytes(pdf)], { type: "application/pdf" });
    frame.remove();
    window.labels = {
      zoomIn: "Enlarge", zoom: "Scale", scroll: "scroll", loading: "Loading", ready: "Ready",
      download: "Save", pdfSent: "Sent", pdfHelp: "Open in a reader", pdfUnavailable: "Use a reader",
    };
    window.present = (source, props = {}, hidden = false) => show({
      source, labels, name: "Report", ...props,
    }, custom, hidden);
    present(photo, { download: true });
  }, [custom, png.toString("base64"), files["/page"][1].toString("base64")]);
  const region = page.getByRole("region");
  const image = page.locator("img");
  const link = page.getByRole("link", { name: "Save" });
  await image.evaluate(el => el.decode());
  await page.getByText("Ready", { exact: true }).waitFor();
  const initial = await image.getAttribute("src");
  assert(await page.getByRole("button", { name: "축소" }).evaluate(el => el.lang === "ko"));
  const enlarge = page.getByRole("button", { name: "Enlarge" });
  assert(await enlarge.evaluate(el => el.closest("[lang]").lang === "en"));
  await enlarge.focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("Tab");
  assert(await page.getByRole("group", { name: "Report scroll" }).evaluate(el => el === document.activeElement));
  await page.keyboard.press("Tab");
  assert(await link.evaluate(el => el === document.activeElement));
  await page.evaluate(() => present(photo));
  assert(await region.evaluate(el => el === document.activeElement && el.matches(":focus-visible")));
  assert.equal(await page.getByRole("status", { name: "Scale" }).innerText(), "125%");
  assert.equal(await image.getAttribute("src"), initial);
  await page.evaluate(() => {
    present(photo, { download: true });
    const outside = document.createElement("button");
    document.body.append(outside);
    outside.focus();
    present(photo);
    if (document.activeElement !== outside) throw Error("focus stolen");
    outside.remove();
    present(photo, { download: true }, true);
  });
  assert.equal(await image.getAttribute("src"), null);
  await page.evaluate(() => present(photo, { download: true }));
  await image.evaluate(el => el.decode());
  const resumed = await image.getAttribute("src");
  assert.notEqual(resumed, initial);
  assert.equal(await link.getAttribute("href"), resumed);

  const pending = [];
  await page.route("**/resume", route => { pending.push(route); });
  await page.evaluate(() => {
    window.remoteImage = { url: location.origin + "/resume", type: "image/png" };
    present(remoteImage);
  });
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) {
      await page.evaluate(() => present(remoteImage, {}, true));
      assert.equal(await image.getAttribute("src"), null);
      await page.evaluate(() => present(remoteImage));
    }
    await page.getByText("Loading", { exact: true }).waitFor();
    assert(await image.evaluate(el => !el.complete && !el.naturalWidth));
    for (let i = 0; !pending.length && i < 100; i++) await page.waitForTimeout(10);
    assert.equal(pending.length, 1);
    await pending.shift().fulfill({ headers: { "Cache-Control": "no-store" }, contentType: "image/png", body: attempt === 2 ? Buffer.from("bad") : png });
    if (attempt < 2) await page.getByText("Ready", { exact: true }).waitFor();
    else await page.getByRole("alert").waitFor();
  }
  await page.evaluate(() => present(paper, { trustedPdf: { blob: paper.slice(), verified: true } }));
  assert.equal(await page.locator("iframe,a").count(), 0);
  await page.evaluate(() => present(paper, { trustedPdf: { blob: paper, verified: true } }));
  await page.getByText("Open in a reader").waitFor();
  await redPage(page);
  await page.getByText("Sent", { exact: true }).waitFor();
  await page.evaluate(() => {
    window.viewerUrl = document.querySelector("iframe").src;
    Object.defineProperty(navigator, "pdfViewerEnabled", { value: false, configurable: true });
    const create = URL.createObjectURL.bind(URL);
    const revoke = URL.revokeObjectURL.bind(URL);
    window.owned = [];
    window.freed = [];
    URL.createObjectURL = blob => {
      const url = create(blob);
      owned.push(url);
      return url;
    };
    URL.revokeObjectURL = url => { freed.push(url); revoke(url); };
    window.fallback = download => present(paper, { download, trustedPdf: { blob: paper, verified: true } });
    fallback(false);
    if (freed.length !== 1 || freed[0] !== viewerUrl) throw Error("viewer URL not released");
  });
  assert.equal(await page.locator("iframe,a").count(), 0);
  assert.match(await page.getByRole("status").innerText(), custom ? /unsupported/ : /Use a reader/);
  assert.equal(await page.evaluate(() => owned.length), 0);
  await page.evaluate(() => fallback(true));
  await link.focus();
  await page.evaluate(() => fallback(false));
  assert(await region.evaluate(el => document.activeElement === el));
  await page.evaluate(() => { fallback(true); window.unmount(); });
  const [created, released] = await page.evaluate(() => [[viewerUrl, ...owned], freed]);
  assert.equal(created.length, 3);
  assert.deepEqual(created, released);
}

async function check(browser, origin, width, custom) {
  const page = await browser.newPage({ viewport: { width, height: 760 } });
  const errors = [];
  page.on("pageerror", err => errors.push(err.message));
  page.setDefaultTimeout(6000);
  await page.goto(origin);
  await page.waitForFunction(() => window.show);
  requests.length = 0;
  await page.evaluate(custom => {
    window.custom = custom;
    window.addEventListener("message", e => {
      if (e.data === "unexpected") throw Error("HTML executed");
    });
    const create = URL.createObjectURL.bind(URL);
    const revoke = URL.revokeObjectURL.bind(URL);
    window.created = [];
    window.released = [];
    URL.createObjectURL = blob => {
      const url = create(blob);
      created.push(url);
      return url;
    };
    URL.revokeObjectURL = url => {
      released.push(url);
      revoke(url);
    };
    window.display = (source, options) => show({ source, name: "자료", ...options }, custom);
    window.remote = (path, type) => display({ url: location.origin + path, type }, { download: true });
    window.displayFile = (bytes, type, file, options) => {
      const data = Uint8Array.from(atob(bytes), ch => ch.charCodeAt(0));
      const source = file ? new File([data], "file", { type }) : new Blob([data], { type });
      window.same = source;
      source.arrayBuffer = source.text = source.stream = () => { throw Error("whole copy"); };
      display(source, { ...options, trustedPdf: { blob: source, verified: true } });
    };
  }, custom);
  const local = (path, file = false, download = true) => page.evaluate(
    ([bytes, type, file, download]) => displayFile(bytes, type, file, { download }),
    [files[path][1].toString("base64"), files[path][0], file, download]);
  const remote = path => page.evaluate(([path, type]) => window.remote(path, type), [path, files[path][0]]);
  const none = async () => assert.equal(await page.locator("a,img,iframe,object,embed,audio,video").count(), 0);
  const button = name => page.getByRole("button", { name });
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  const cdp = await page.context().newCDPSession(page);
  const ax = async () => (await cdp.send("Accessibility.getFullAXTree")).nodes.filter(n => !n.ignored);
  const denied = [origin + "/redirect", origin + "/redirect-other", other + "/wrong"];
  for (const url of denied) {
    const delta = await page.evaluate(url => {
      const { previews, fallbacks } = counts;
      display({ url, type: "application/pdf" }, { download: true });
      return [counts.previews - previews, counts.fallbacks - fallbacks];
    }, url);
    assert.deepEqual(delta, [0, Number(custom)]);
    await none();
    assert.equal(await page.getByRole("status").count(), 1);
  }
  await page.evaluate(() => {
    const source = new Blob(["a"], { type: "application/pdf" });
    display(source, { trustedPdf: { verified: true, blob: source.slice(0, 1, source.type) }, download: true });
  });
  await none();
  for (const type of ["image/svg+xml", "text/html", "application/zip"]) {
    await page.evaluate(type => display(new Blob(["<script>throw Error()</script>"], { type })), type);
    await none();
    assert.match(await page.getByRole("status").innerText(), custom ? /unsupported/ : /지원/);
  }
  assert.deepEqual(requests, []);
  assert.equal(await page.evaluate(() => created.length), 0);

  await local("/image", true, false);
  await page.locator("img").evaluate(el => el.decode());
  assert.equal(await page.locator("a").count(), 0);
  assert.equal(await page.locator(".host article").count(), Number(custom));
  assert(await fits());
  const tree = await ax();
  for (const [role, name] of [["region", "자료"], ["image", "자료"], ["button", "확대"], ["button", "축소"]]) {
    assert(tree.some(node => node.role.value === role && node.name.value === name), role);
  }
  assert(tree.some(node => node.role.value === "status"));
  await page.evaluate(() => document.querySelector("section").style.setProperty("--sc-file-preview-gap", "18px"));
  assert.equal(await page.locator("section").evaluate(el => getComputedStyle(el).paddingLeft), "18px");
  const initial = await page.locator("img").boundingBox();
  await page.keyboard.press("Tab");
  assert(await button("축소").evaluate(el => el === document.activeElement && getComputedStyle(el).outlineStyle !== "none"));
  await page.keyboard.press("Enter");
  assert.equal(await page.locator("output").innerText(), "75%");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Space");
  await button("확대").click();
  assert.equal(await page.locator("output").innerText(), "125%");
  assert((await page.locator("img").boundingBox()).width > initial.width);
  assert(await fits());
  await local("/image");
  assert(await page.getByRole("region").evaluate(el => document.activeElement === el));
  assert.equal(await page.locator("output").innerText(), "100%");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link").click()]);
  assert.deepEqual(readFileSync(await download.path()), png);
  const red = await local("/page").then(() => redPage(page));
  assert.equal(await page.getByTitle("자료").count(), 1);
  assert.equal(await page.getByText(/PDF 리더/).count(), 1);
  assert(await fits());

  let stopped = 0;
  for (const [path, fromUrl] of [["/sound", false], ["/clip", true], ["/song", true], ["/movie", false]]) {
    if (fromUrl) await remote(path);
    else await local(path, path === "/movie");
    const player = await page.locator("audio,video").elementHandle();
    await page.waitForFunction(el => el.readyState >= 1, player);
    assert(await player.evaluate(el => el.controls && el.paused && !el.autoplay && el.currentTime === 0 && el.played.length === 0));
    assert.equal(await page.locator("a").count(), Number(!fromUrl));
    assert(await fits());
    await page.getByRole("region").focus();
    await page.keyboard.press("Tab");
    assert(await player.evaluate(el => el === document.activeElement), path + " focus");
    await page.keyboard.press("Space");
    await page.waitForFunction(el => el.currentTime > 0 && !el.paused, player);
    await page.keyboard.press("Space");
    await page.waitForFunction(el => el.paused && !el.ended, player);
    assert(await player.evaluate(el => el === document.activeElement));
    await page.keyboard.press("Space");
    await page.waitForFunction(el => el.currentTime > 0 && !el.paused, player);
    await remote("/image");
    assert(await player.evaluate(el => el.paused && !el.hasAttribute("src")));
    stopped++;
    await page.locator("img").evaluate(el => el.decode());
  }
  await remote("/slow");
  await page.getByText("불러오는 중…").waitFor();
  const old = await page.locator("img").elementHandle();
  await local("/image");
  await old.evaluate(el => el.dispatchEvent(new Event("error")));
  await page.waitForTimeout(450);
  assert.equal(await page.getByText("미리보기 준비 완료").count(), 1);
  await page.evaluate(() => window.remote("/wrong", "image/png"));
  await page.getByRole("alert").waitFor();
  await none();
  for (const type of ["image/png", "audio/wav", "video/mp4"]) {
    await page.evaluate(type => display(new Blob(["bad"], { type }), { download: true }), type);
    await page.getByRole("alert").waitFor();
    await none();
    assert(await page.evaluate(() => released.length === created.length));
  }
  for (let i = 0; i < 5; i++) await local("/image");
  // Reparent the same playing Blob, without changing source or losing ownership.
  await local("/sound");
  const before = await page.locator("audio").elementHandle();
  await before.evaluate(el => el.play());
  await page.evaluate(() => show({ source: window.same, name: "자료" }, !custom));
  assert(await before.evaluate(el => el.paused && !el.hasAttribute("src")));
  stopped++;
  const moved = await page.locator("audio").elementHandle();
  assert(await moved.evaluate(el => el.paused && el.hasAttribute("src")));
  await page.evaluate(() => show({ source: window.same, name: "자료" }, custom));
  assert(await moved.evaluate(el => el.paused && !el.hasAttribute("src")));
  const last = await page.locator("audio").elementHandle();
  await last.evaluate(el => el.play());
  const totals = await page.evaluate(() => {
    window.unmount();
    return { created, released, counts };
  });
  assert(await last.evaluate(el => el.paused && !el.hasAttribute("src")));
  assert.deepEqual(totals.created, totals.released);
  assert.equal(new Set(totals.created).size, totals.created.length);
  assert.equal(totals.counts.cleaned, totals.counts.mounted);
  assert.equal(totals.counts.mounted, custom ? 24 : 1);
  const hits = path => requests.filter(p => p === path).length;
  for (const path of ["/song", "/clip", "/slow", "/wrong"]) assert.equal(hits(path), 1, path);
  assert.equal(hits("/image"), 4);
  assert.equal(requests.length, 8);
  assert.deepEqual(errors, []);
  console.log({ width, custom, red, stopped: stopped + 1, urls: totals.created.length,
    layouts: totals.counts.cleaned, requests: requests.length });
  await checkReconnections(page, custom);
  for (const type of ["audio/x-wav", "audio/wave", "audio/vnd.wave", "audio/wav; codecs=1", "audio/mp3"]) {
    await page.reload();
    await page.waitForFunction(() => window.show);
    const body = files[type === "audio/mp3" ? "/song" : "/sound"][1];
    await page.evaluate(([bytes, type, custom]) => {
      const source = new File([Uint8Array.from(atob(bytes), ch => ch.charCodeAt(0))], "test", { type });
      window.toggle = download => show({ source, name: "WAV", download }, custom);
      toggle(true);
    }, [body.toString("base64"), type, custom]);
    const audio = await page.locator("audio").elementHandle();
    await audio.evaluate(el => el.play());
    await page.evaluate(() => toggle(false));
    assert(await audio.evaluate(el => el.isConnected && !el.paused && el.currentSrc === el.src));
    await page.evaluate(() => window.unmount());
  }
  assert.deepEqual(errors, []);
  console.log("Tab/Space media, focus, Activity, other window, PDF fallback, labels and MIME passed");
  await page.close();
}

const first = await listen();
const second = await listen();
other = second.url;
try {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    const example = await browser.newPage();
    await example.goto(first.url + "/?example");
    await example.waitForFunction(() => window.passed, undefined, { timeout: 10000 });
    await example.close();
    for (const width of [320, 1120]) {
      for (const custom of [false, true]) await check(browser, first.url, width, custom);
    }
  } finally {
    await browser.close();
  }
} finally {
  first.server.close();
  second.server.close();
}
