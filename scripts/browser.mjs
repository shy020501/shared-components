// Runs inside the offline consumer. Tools live outside its module search path.
import { strict as assert } from "node:assert";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readlinkSync, realpathSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium } from "playwright-core";
import semver from "semver";
import ts from "typescript";

const json = path => JSON.parse(readFileSync(path, "utf8"));
const { root, build: stage, network, browser, contracts, aliases, entries, tests } = json("contract.json");
assert(!existsSync(join(root, "registry.yaml")) && !existsSync(join(stage, "inputs")));
assert.notEqual(readlinkSync("/proc/self/ns/net"), network);
const version = name => json(`node_modules/${name}/package.json`).version;
assert.equal(version("react"), version("react-dom"), "React and React DOM versions differ");
const api = [];
const assets = {
  ".svg": "image/svg+xml", ".jpeg": "image/jpeg", ".gif": "image/gif", ".woff": "font/woff",
  ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".woff2": "font/woff2",
};
const loader = Object.fromEntries(Object.keys(assets).map(ext => [ext, "file"]));

async function browserBuild(contents, outdir) {
  const result = await build({
    stdin: { contents, resolveDir: process.cwd() },
    bundle: true, format: "esm", jsx: "automatic", metafile: true, outdir,
    entryNames: "main", write: false, logLevel: "silent",
    define: { "process.env.NODE_ENV": '"production"' },
    loader,
  });
  for (const input of Object.keys(result.metafile.inputs)) {
    assert(!input.startsWith("../"), "bundle input outside consumer");
  }
  return result;
}

async function runtimeExports(entry) {
  // Re-export the whole ESM surface, including values not used in the example.
  const { metafile } = await browserBuild(`export * from "${entry}";`, "api-check");
  const output = Object.values(metafile.outputs).find(file => file.entryPoint === "<stdin>");
  assert(output, `${entry}: no JavaScript entry point`);
  return new Set(output.exports);
}

const sources = {};
for (const [name, item] of Object.entries(contracts)) {
  assert(semver.satisfies(process.version, item.node), `${name} needs Node ${item.node}`);
  for (const [dep, range] of Object.entries(item.dependencies)) {
    assert(semver.satisfies(version(dep), range), `${name} needs ${dep} ${range}, got ${version(dep)}`);
  }
  const keys = Object.keys(item.api);
  const props = keys.filter(key => key.endsWith("Props"));
  assert(props.length && props.length < keys.length, `${name}: expected component and Props`);
  assert(keys.every(key => /^[A-Za-z_$][\w$]*$/.test(key)), "expected named exports");
  const runtime = await runtimeExports(aliases[name]?.[0] ?? name);
  const prefix = `P${api.length}`;
  const names = keys.map(key => `${key} as ${prefix}_${key}`);
  api.push(`import type { ${names.join(", ")} } from "${name}";`);
  // Generic Props do not need to be instantiated to check the type-only export.
  api.push(`type ${prefix} = keyof typeof import("${name}");`);
  for (const key of props) {
    api.push(`const ${prefix}_${key}_type: "${key}" extends ${prefix} ? never : true = true;`);
  }
  // Signatures remain descriptive text. Never evaluate them as TypeScript.
  for (const [key, description] of Object.entries(item.api)) {
    const signature = description.trim();
    if (props.includes(key) || /^(type |interface |\{)/.test(signature)) continue;
    if (!signature.includes("=>") && !signature.includes("(")) continue;
    const value = `${prefix}_value_${key}`;
    api.push(`
      import { ${key} as ${value} } from "${name}";
      const ${value}_check: React.JSXElementConstructor<any> | ((...a: never[]) => unknown)
        = ${value};
    `);
  }
  // Only TypeScript values must exist in JS. Type-only exports remain legal.
  for (const key of keys.filter(key => !runtime.has(key))) {
    api.push(`const ${prefix}_runtime_${key}: "${key}" extends ${prefix}
      ? "No matching export for ${key} in ${name}" : true = true;`);
  }
  const documented = keys.filter(key => runtime.has(key)).map(key => JSON.stringify(key)).join(" | ") || "never";
  api.push(`
    type ${prefix}_values = (typeof import("${name}"))[${prefix} & (${documented})];
    type ${prefix}_components = Extract<${prefix}_values, React.JSXElementConstructor<any>>;
    const ${prefix}_component: [${prefix}_components] extends [never]
      ? "Missing documented React component in ${name}" : true = true;
  `);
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
const compilation = spawnSync(process.execPath, [tsc, "--project", "tsconfig.json", "--listFiles",
  "--pretty", "false"], { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
if (compilation.error) throw compilation.error;
if (compilation.status !== 0) {
  for (const line of compilation.stdout.split("\n")) {
    if (line.includes("error TS")) console.error(line);
  }
  throw new Error("TypeScript validation failed");
}
const standardLibrary = dirname(ts.getDefaultLibFilePath({}));
for (const line of compilation.stdout.trimEnd().split("\n")) {
  const input = realpathSync(line);
  if (dirname(input) === standardLibrary && /\/lib(?:\.[\w.-]+)?\.d\.ts$/.test(input)) continue;
  const path = relative(".", input);
  assert(!path.startsWith("../"), `TypeScript input outside consumer: ${path}`);
  // Type-only imports do not reach esbuild. Check direct imports in the component,
  // including declarations resolved from hoisted transitive npm dependencies.
  for (const [name, source] of Object.entries(sources)) {
    const base = resolve(dirname(source));
    if (!input.startsWith(base + "/")) continue;
    const info = ts.preProcessFile(readFileSync(input, "utf8"), true, true);
    for (const {fileName} of info.importedFiles) {
      if (fileName.startsWith(".")) {
        const target = resolve(dirname(input), fileName);
        assert(target === base || target.startsWith(base + "/"),
          `${path}: import outside component`);
        continue;
      }
      const dep = fileName.split("/").slice(0, fileName.startsWith("@") ? 2 : 1).join("/");
      assert(Object.hasOwn(contracts[name].dependencies, dep), `${path}: undeclared dependency ${dep}`);
    }
  }
}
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

const mime = { ...assets, ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };
async function bundle(key, entry) {
  const outdir = key === "@host" ? "dist/host" : join("dist", "examples", key);
  mkdirSync(outdir, { recursive: true });
  const { outputFiles, metafile } = await browserBuild(
    `import {verify} from "./${entry}"; window.result = Promise.resolve().then(() => verify());`,
    outdir,
  );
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

async function exercise(instance, files, entry) {
  const server = createServer((req, res) => {
    let path;
    try {
      path = decodeURIComponent(req.url.split("?", 1)[0].slice(1));
    } catch {
      return res.writeHead(400).end();
    }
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
  async function run() {
    await page.goto(`http://127.0.0.1:${server.address().port}/index.html`);
    const ok = await page.evaluate(async () => {
      try {
        if (!window.result) return false;
        await window.result;
        return document.querySelector("#root").childElementCount > 0;
      } catch {
        return false;
      }
    });
    assert(ok, `${entry}: Chromium verify() failed or empty #root`);
    assert.deepEqual(errors, [], `${entry}: Chromium errors: ${errors.join(", ")}`);
  }
  // Start outside the page before navigation. Synchronous JS blocks page timers.
  let timer;
  try {
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${entry}: verify() timed out (10s)`)), 10000);
    });
    await Promise.race([deadline, run()]);
  } finally {
    clearTimeout(timer);
    server.close();
    await page.close();
  }
}

const instance = await chromium.launch({ executablePath: browser });
try {
  for (const [key, entry] of Object.entries(entries)) {
    await exercise(instance, await bundle(key, entry), entry);
    console.log(`${entry}: bundle and Chromium ${instance.version()} passed`);
  }
} finally {
  await instance.close();
}
