import assert from "node:assert/strict";
import { copyFileSync, readFileSync, writeFileSync, readdirSync } from "node:fs";
import { build } from "esbuild";

import { checkCopies, components, read } from "./sources.mjs";

checkCopies();
const result = await build({
  entryPoints: ["main.tsx"], bundle: true, tsconfig: "check.json",
  minify: true, outdir: "dist", metafile: true, target: "es2022",
});
const inputs = Object.keys(result.metafile.inputs);
for (const id of Object.keys(components)) {
  assert(inputs.includes("copies/" + id + "/index.ts"), "Missing entry: " + id);
}
copyFileSync("index.html", "dist/index.html");
const licenses = [];
const lock = read("package-lock.json");
for (const [path, pkg] of Object.entries(lock.packages)) {
  if (!path || pkg.dev) continue;
  const installed = read(path + "/package.json");
  assert.equal(installed.name, path.slice("node_modules/".length));
  assert.equal(installed.version, pkg.version);
  console.log(installed.name, pkg.version, pkg.integrity);
  const license = readdirSync(path).find(name => /^license(\..*)?$/i.test(name));
  assert(license, path);
  licenses.push(installed.name + " " + pkg.version, readFileSync(path + "/" + license, "utf8"));
  if (installed.name === "tslib") licenses.push(readFileSync(path + "/CopyrightNotice.txt", "utf8"));
}
writeFileSync("dist/licenses.txt", licenses.join("\n"));
console.log("Build inputs", inputs);
