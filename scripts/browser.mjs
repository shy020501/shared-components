// Runs inside the offline consumer. Tools live outside its module search path.
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium } from "playwright-core";
import semver from "semver";

const json = path => JSON.parse(readFileSync(path, "utf8"));
const { root, build: stage, network, browser, contracts, aliases, entries, tests } = json("contract.json");
assert(!existsSync(join(root, "registry.yaml")) && !existsSync(join(stage, "inputs")));
assert.notEqual(readlinkSync("/proc/self/ns/net"), network);
const version = name => json(`node_modules/${name}/package.json`).version;
assert.equal(version("react"), version("react-dom"), "React and React DOM versions differ");
const api = [];
const sources = {};
for (const [name, item] of Object.entries(contracts)) {
  assert(semver.satisfies(process.version, item.node), `${name} needs Node ${item.node}`);
  for (const [dep, range] of Object.entries(item.dependencies)) {
    assert(semver.satisfies(version(dep), range), `${name} needs ${dep} ${range}, got ${version(dep)}`);
  }
  const props = item.api.filter(key => key.endsWith("Props"));
  assert(props.length && props.length < item.api.length, `${name}: expected component and Props`);
  assert(item.api.every(key => /^[A-Za-z_$][\w$]*$/.test(key)), "expected named exports");
  const prefix = `P${api.length}`;
  const names = item.api.map(key => `${key} as ${prefix}_${key}`);
  api.push(`import type { ${names.join(", ")} } from "${name}";`);
  // Generic Props do not need to be instantiated to check the type-only export.
  api.push(`type ${prefix} = keyof typeof import("${name}");`);
  for (const key of props) {
    api.push(`const ${prefix}_${key}_type: "${key}" extends ${prefix} ? never : true = true;`);
  }
  api.push(`const ${prefix}_value: [${prefix}] extends [never] ? never : true = true;`);
  sources[name] = aliases[name]?.[0] ?? `node_modules/${name}/src/index.ts`;
}
writeFileSync("public.ts", api.join("\n"));
writeFileSync("tsconfig.json", JSON.stringify({
  compilerOptions: {
    strict: true, noEmit: true, module: "ESNext", moduleResolution: "Bundler",
    jsx: "react-jsx", target: "ES2022", paths: aliases, types: ["react", "react-dom"],
  },
  include: ["public.ts", ...Object.values(entries), ...Object.values(sources), ...(tests ? ["tests"] : [])],
}));
const tsc = fileURLToPath(new URL("node_modules/typescript/bin/tsc", import.meta.url));
execFileSync(process.execPath, [tsc, "--project", "tsconfig.json"], { stdio: "inherit" });
console.log("TypeScript passed");
if (tests) {
  const alias = Object.fromEntries(Object.entries(aliases).map(([name, [src]]) => [name, resolve(src)]));
  writeFileSync("vitest.config.mjs", `export default ${JSON.stringify({
    resolve: { alias },
    test: { environment: "jsdom", maxWorkers: 1, allowOnly: false, include: ["tests/**/*.{test,spec}.{ts,tsx}"] },
  })}`);
  execFileSync(process.execPath, ["node_modules/vitest/vitest.mjs", "run", "--reporter=junit",
    "--outputFile=results.xml"], { stdio: "inherit" });
}

const assets = {
  ".svg": "image/svg+xml", ".jpeg": "image/jpeg", ".gif": "image/gif", ".woff": "font/woff",
  ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".woff2": "font/woff2",
};
const mime = { ...assets, ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };
async function bundle(key, entry) {
  const outdir = key === "@host" ? "dist/host" : join("dist", "examples", key);
  mkdirSync(outdir, { recursive: true });
  const { outputFiles, metafile } = await build({
    stdin: { contents: `import {verify} from "./${entry}"; window.result = Promise.resolve().then(() => verify());`,
      resolveDir: process.cwd() },
    bundle: true, format: "esm", jsx: "automatic", metafile: true, outdir,
    entryNames: "main", write: false, logLevel: "silent",
    define: { "process.env.NODE_ENV": '"production"' },
    loader: Object.fromEntries(Object.keys(assets).map(ext => [ext, "file"])),
  });
  for (const input of Object.keys(metafile.inputs)) {
    assert(!input.startsWith("../"), "bundle input outside consumer");
  }
  for (const [name, source] of Object.entries(sources)) {
    if (key === "@host" || contracts[name].id === key) {
      assert(relative(".", source) in metafile.inputs, `${entry}: missing public import of ${name}`);
    }
  }
  const files = new Map(outputFiles.map(file => [relative(outdir, file.path), file.contents]));
  const css = files.has("main.css") ? '<link rel="stylesheet" href="main.css">' : "";
  files.set("index.html", `<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,">${css}
    <div id="root"></div><script type="module" src="main.js"></script>`);
  for (const [name, body] of files) writeFileSync(join(outdir, name), body);
  return files;
}

async function exercise(instance, files) {
  const server = createServer((req, res) => {
    const path = req.url.slice(1);
    if (!files.has(path)) return res.writeHead(404).end();
    res.setHeader("Content-Type", mime[extname(path)]);
    res.end(files.get(path));
  });
  await new Promise((ok, fail) => server.once("error", fail).listen(0, "127.0.0.1", ok));
  const page = await instance.newPage();
  const errors = [];
  page.on("pageerror", () => errors.push("page error"));
  page.on("console", msg => { if (msg.type() === "error") errors.push("console error"); });
  page.on("requestfailed", () => errors.push("failed request"));
  page.on("response", r => { if (!r.ok()) errors.push(`HTTP ${r.status()}`); });
  try {
    await page.goto(`http://127.0.0.1:${server.address().port}/index.html`);
    const ok = await page.evaluate(async () => {
      try {
        if (!window.result) return false;
        await Promise.race([window.result, new Promise((_, fail) => setTimeout(fail, 10000))]);
        return document.querySelector("#root").childElementCount > 0;
      } catch {
        return false;
      }
    });
    assert(ok, "Chromium verify() failed or empty #root");
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
    server.close();
  }
}

const instance = await chromium.launch({ executablePath: browser });
try {
  for (const [key, entry] of Object.entries(entries)) {
    await exercise(instance, await bundle(key, entry));
    console.log(`${entry}: bundle and Chromium ${instance.version()} passed`);
  }
} finally {
  await instance.close();
}
