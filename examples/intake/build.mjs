import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, lstatSync, writeFileSync, copyFileSync } from "node:fs";
import { isAbsolute, sep } from "node:path";
import { build } from "esbuild";

const read = file => readFileSync(file, "utf8");
const json = file => JSON.parse(read(file));
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const { commit, mode, sources } = json("sources.json");
const { paths } = json("check.json").compilerOptions;
assert.equal(mode, "source_copy");
assert.deepEqual(read("components.txt").trim().split(/\s+/), Object.keys(sources));
assert.deepEqual(readdirSync("copies").sort(), Object.keys(sources));
console.log(mode, commit, "package-lock.json", sha(readFileSync("package-lock.json")));
for (const [id, { name, version, tree, files }] of Object.entries(sources)) {
  assert.deepEqual(paths[name], ["./copies/" + id + "/index.ts"]);
  const base = "copies/" + id + "/";
  assert(lstatSync(base).isDirectory());
  const installed = {};
  for (const entry of readdirSync(base, { recursive: true })) {
    const stat = lstatSync(base + entry);
    if (stat.isDirectory()) continue;
    assert(stat.isFile());
    installed[entry.split(sep).join("/")] = sha(readFileSync(base + entry));
  }
  assert.deepEqual(installed, files);
  console.log(name, version, tree, Object.keys(files).length, "files verified");
}

const lock = json("package-lock.json");
const noticesPath = "THIRD_PARTY_LICENSES.txt";
const calendarNotice = readFileSync("copies/date_time_picker/" + noticesPath);
assert.equal(sha(calendarNotice), sources.date_time_picker.files[noticesPath]);
const licenses = [];
for (const [path, info] of Object.entries(lock.packages)) {
  if (!path || info.optional && info.dev) continue;
  const { name, version } = json(path + "/package.json");
  assert.equal(version, info.version);
  assert(path.endsWith("node_modules/" + name));
  if (info.dev) continue;
  const notices = readdirSync(path).filter(file => /license|notice|copyright/i.test(file));
  // client-only is an empty marker from React and ships no separate MIT file.
  if (!notices.length) assert.equal(name, "client-only");
  licenses.push(name + " " + version + " (" + info.license + ")",
    ...notices.map(file => read(path + "/" + file)));
}

const { metafile } = await build({
  entryPoints: ["main.tsx"], outdir: "dist", bundle: true, minify: true,
  format: "esm", tsconfig: "check.json", metafile: true, legalComments: "inline",
});
for (const input of Object.keys(metafile.inputs)) {
  assert(!isAbsolute(input) && !input.startsWith("../"), "external build input");
}
for (const [entry] of Object.values(paths)) assert(entry.slice(2) in metafile.inputs);
copyFileSync("index.html", "dist/index.html");
writeFileSync("dist/licenses.txt", Buffer.concat([
  calendarNotice, Buffer.from("\n\n" + licenses.join("\n\n")),
]));
console.log(Object.keys(metafile.inputs).length, "bundle inputs verified");
for (const file of ["main.js", "main.css", "index.html", "licenses.txt"]) {
  console.log(file, sha(readFileSync("dist/" + file)));
}
