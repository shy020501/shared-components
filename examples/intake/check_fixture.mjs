// Run with the host's Node, including the oldest supported Node 24 release.
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";

const output = execFileSync(process.execPath, ["--input-type=module", "-e", 'import "./fixture.mjs"'],
  { timeout: 5000, encoding: "utf8" });
assert.equal(output, "");
const child = spawn(process.execPath, ["fixture.mjs"], { stdio: ["ignore", "pipe", "inherit"] });
const exited = once(child, "exit");
const lines = createInterface({ input: child.stdout });
const timeout = setTimeout(() => child.kill("SIGKILL"), 10000);
const log = [];
try {
  for await (const line of lines) {
    log.push(line);
    if (log.length === 1) {
      assert.match(line, /^http:\/\/127\.0\.0\.1:\d+$/);
      const response = await fetch(line);
      assert.equal(response.status, 200);
      assert.match(await response.text(), /창작 공간 신청/);
      child.kill("SIGTERM");
    }
  }
  assert.deepEqual(await exited, [0, null]);
  assert.equal(log[1], "Fixture stopped, TCP connections: 0");
  console.log(process.version, "import, CLI startup, HTTP and shutdown passed");
} finally {
  clearTimeout(timeout);
  if (child.exitCode === null && !child.signalCode) child.kill("SIGKILL");
  await exited;
}
