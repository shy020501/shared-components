// Run in the standalone host only. Never forward browser, DB or Compose diagnostics verbatim.
import { execFileSync } from "node:child_process";
import { createHash, randomBytes, X509Certificate } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { chromium } from "playwright-core";
import { exercise } from "./https.mjs";

const project = "sc13-web-" + randomBytes(10).toString("hex");
const run = mkdtempSync(join(tmpdir(), project));
const config = join(run, "config");
const env = { ...process.env, WEB_RUN: run, COMPOSE_PARALLEL_LIMIT: "1", SCHEMA_VERSION: "1", IDLE_SECONDS: "1800" };
const secrets = new Set();
const output = [];
let step = "setup";
function command(bin, args, options = {}) {
  return execFileSync(bin, args, { env, encoding: "utf8", stdio: "pipe", ...options })?.trim();
}
function compose(...args) {
  return command("docker", ["compose", "-p", project, "-f", "compose.yaml", ...args]);
}
function sql(statement) {
  return compose("exec", "-T", "db", "psql", "-U", "reader", "-d", "library",
    "-XAt", "-v", "ON_ERROR_STOP=1", "-c", statement);
}
function check(value) {
  if (!value) throw Error();
}
function remember(value) {
  check(value?.length > 7);
  secrets.add(value);
}
function scan() {
  const surfaces = output.join("\n");
  check(!surfaces.includes("$argon2") && !surfaces.includes("PRIVATE KEY"));
  for (const secret of secrets) check(!surfaces.includes(secret));
}
function stage(label) {
  step = label;
  console.log(label);
}

function browserPath() {
  for (const name of ["chromium", "chromium-browser", "google-chrome"]) {
    try { return command("which", [name]); } catch { /* try the next executable */ }
  }
  throw Error();
}

function certificate() {
  mkdirSync(config, { mode: 0o755 });
  chmodSync(config, 0o755);
  for (const file of ["admin", "password"]) {
    const value = randomBytes(32).toString("hex");
    remember(value);
    writeFileSync(join(run, file), value);
    chmodSync(join(run, file), 0o444);
  }
  const cert = join(config, "cert.pem");
  const key = join(config, "key.pem");
  command("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
    "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1", "-keyout", key, "-out", cert]);
  for (const file of [cert, key]) chmodSync(file, 0o444);
  remember(readFileSync(key, "utf8").split("\n")[1]);
  const { publicKey } = new X509Certificate(readFileSync(cert));
  return createHash("sha256").update(publicKey.export({ type: "spki", format: "der" })).digest("base64");
}

async function up(page) {
  compose("up", "-d", "--no-build", "web");
  const address = compose("port", "web", "8443");
  check(/^127\.0\.0\.1:\d+$/.test(address));
  const origin = "https://" + address;
  writeFileSync(join(config, "next"), origin);
  chmodSync(join(config, "next"), 0o444);
  renameSync(join(config, "next"), join(config, "origin"));
  for (const service of ["db", "web"]) {
    const uid = Number(compose("exec", "-T", service, "id", "-u"));
    check(uid > 0);
    console.log(service, "uid", uid);
  }
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await page.goto(origin, { timeout: 5000 });
      if (response?.ok()) break;
    } catch { /* TLS may still be starting */ }
    if (attempt === 30) throw Error();
    await wait(250);
  }
  check(sql("SELECT max(v) FROM revisions") === env.SCHEMA_VERSION);
  if (env.SCHEMA_VERSION === "2") {
    check(sql("SELECT count(*) FROM pg_indexes WHERE indexname='books_by_owner'") === "1");
  }
  return origin;
}

async function restart(page, expiry) {
  output.push(compose("logs", "--no-color"));
  scan();
  compose("stop", "web");
  compose("rm", "-f", "web");
  if (!expiry) {
    stage("Recreate PostgreSQL, force migration failure, verify rollback");
    compose("up", "-d", "--no-build", "--force-recreate", "--wait", "--wait-timeout", "90", "db");
    check(sql("SELECT count(*) FROM books") === "2");
    env.SCHEMA_VERSION = "2";
    sql("CREATE INDEX books_by_owner ON books(id)");
    let failed = false;
    try {
      // Keep the valid origin. A server that ignores the failed migration must fail this test.
      compose("run", "--rm", "--no-deps", "web", "timeout", "20",
        "/tmp/env/bin/python", "-B", "runtime.py");
    } catch (error) {
      output.push(error.stderr, error.stdout);
      failed = error.status === 78 && error.stderr.includes("Schema migration failed");
    }
    check(failed && sql("SELECT max(v) FROM revisions") === "1");
    sql("DROP INDEX books_by_owner");
    stage("Retry upgrade with original volume and browser session");
  } else {
    env.IDLE_SECONDS = "4";
    stage("Restart with four-second idle expiry");
  }
  rmSync(join(config, "origin"));
  return up(page);
}

async function outage(page, status) {
  stage("Database unavailable and recovery");
  compose("stop", "db");
  try {
    for (const path of ["/auth/me", "/auth/csrf", "/api/books"]) {
      check(await status(page, path) === 503);
    }
  } finally {
    compose("up", "-d", "--no-build", "--wait", "--wait-timeout", "90", "db");
  }
  check(await status(page, "/auth/me") === 200);
  check(await status(page, "/api/books") === 200);
}

let browser;
try {
  const pin = certificate();
  stage("Build independent images");
  command("docker", ["compose", "-p", project, "-f", "compose.yaml", "build", "--no-cache"],
    { stdio: "inherit" });
  stage("PostgreSQL readiness and HTTPS");
  compose("up", "-d", "--no-build", "--wait", "--wait-timeout", "90", "db");
  console.log(sql("SHOW server_version"));
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || browserPath(),
    args: ["--ignore-certificate-errors-spki-list=" + pin],
  });
  console.log("Chromium", browser.version());
  await exercise({ browser, up, restart, outage, remember, output, check, stage });
  stage("Inspect static files, URLs, storage and logs");
  output.push(compose("logs", "--no-color"));
  for (const file of ["index.html", "main.js", "main.css"]) {
    output.push(readFileSync(join("dist", file), "utf8"));
    output.push(compose("exec", "-T", "web", "cat", "static/" + file));
  }
  scan();
  console.log("HTTPS, PostgreSQL, migrations and sensitive data checks passed");
} catch (error) {
  console.error("Verification failed at", step, error.stack?.match(/(?:https|compose)\.mjs:\d+:\d+/g));
  process.exitCode = 1;
} finally {
  try {
    try {
      await browser?.close();
    } finally {
      compose("down", "--volumes", "--rmi", "all", "--remove-orphans");
    }
  } finally {
    rmSync(run, { recursive: true, force: true });
  }
}
