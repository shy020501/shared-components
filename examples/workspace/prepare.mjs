// Run once in an extracted host, with a Git checkout available only at this step.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { components, revision, checkCopies } from "./sources.mjs";

const repository = process.argv[2];
assert(repository, "Usage: node prepare.mjs <repository>");
const git = (...args) => execFileSync("git", ["-C", repository, ...args]);
mkdirSync("copies");
for (const [id, source] of Object.entries(components)) {
  const root = revision + ":components/frontend/" + id;
  const pkg = JSON.parse(git("show", root + "/package.json"));
  assert.equal(pkg.version, source.version);
  assert.equal(pkg.name, "@shared-components/" + id.replaceAll("_", "-"));
  assert.equal(pkg.exports, "./src/index.ts");
  const src = root + "/src";
  assert.equal(git("rev-parse", src).toString().trim(), source.tree);
  const dest = "copies/" + id;
  mkdirSync(dest);
  execFileSync("tar", ["-xf", "-", "-C", dest], { input: git("-c", "tar.umask=0022", "archive", src) });
}
checkCopies();
