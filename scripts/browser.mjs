// Runs inside the offline consumer. Tools live outside its module search path.
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readlinkSync, realpathSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, join, relative, resolve } from "node:path";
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
const symbolChecks = new Map();
const exportErrors = [];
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
  api.push(`type ${prefix} = keyof typeof import("${name}");`);
  let hasComponent = false;
  for (const key of keys) {
    // Keep metadata descriptive. Only the documented type and call forms
    // determine which checks to apply to the actual consumer imports.
    const signature = item.api[key].trim();
    const typeOnly = props.includes(key) || /^(type|interface)\s/.test(signature);
    const binding = `${prefix}_${key}`;
    if (typeOnly) {
      api.push(`import type { ${key} as ${binding} } from "${name}";`);
      api.push(`const type_${binding}: "${key}" extends ${prefix} ? never : true = true;`);
      symbolChecks.set(binding, { name, key, typeOnly });
      if (runtime.has(key)) exportErrors.push(`${name}: expected type-only export ${key}`);
      continue;
    }

    // Use every promised value in an expression. A type-only re-export can
    // disappear from both keyof typeof import(...) and the JS export list.
    const component = /^[A-Z]/.test(key);
    assert(component || /^[a-z]/.test(key), `${name}: expected a letter at the start of ${key}`);
    hasComponent ||= component;
    api.push(`import { ${key} as ${binding} } from "${name}";`);
    const expected = component ? "React.JSXElementConstructor<any>" : "unknown";
    if (!component && (signature.includes("=>") || signature.includes("("))) {
      symbolChecks.set(binding, { name, key, typeOnly });
    }
    api.push(`const value_${binding}: ${expected} = ${binding};`);
    if (!runtime.has(key)) {
      const kind = component ? "component" : "value";
      exportErrors.push(`${name}: No matching export for ${kind} ${key}`);
    }
  }
  assert(hasComponent, `${name}: missing documented React component`);
  sources[name] = aliases[name]?.[0] ?? `node_modules/${name}/src/index.ts`;
}
writeFileSync("public.ts", api.join("\n"));
const config = {
  compilerOptions: {
    strict: true, noEmit: true, module: "ESNext", moduleResolution: "Bundler",
    jsx: "react-jsx", target: "ES2022", paths: aliases, types: ["react", "react-dom"],
  },
  include: ["public.ts", ...Object.values(entries), ...Object.values(sources), ...(tests ? ["tests"] : [])],
};
writeFileSync("tsconfig.json", JSON.stringify(config));
const parsed = ts.parseJsonConfigFileContent(config, ts.sys, ".");
const program = ts.createProgram(parsed.fileNames, parsed.options);
const diagnostics = [...parsed.errors, ...ts.getPreEmitDiagnostics(program)];
const publicSource = program.getSourceFile("public.ts");
assert(publicSource, "missing TypeScript public.ts input");
const checker = program.getTypeChecker();
for (const statement of publicSource.statements) {
  if (!ts.isImportDeclaration(statement)) continue;
  for (const { name: binding } of statement.importClause.namedBindings.elements) {
    const check = symbolChecks.get(binding.text);
    if (!check) continue;
    const { name, key, typeOnly } = check;
    if (typeOnly) {
      // A type-only alias may point to a value. Inspect the final symbol without
      // instantiating generic declarations or depending on their type parameters.
      const alias = checker.getSymbolAtLocation(binding);
      const target = alias && checker.getAliasedSymbol(alias);
      if (!(target?.flags & ts.SymbolFlags.Type)) {
        exportErrors.push(`${name}: ${key} must resolve to a type declaration`);
      }
    } else if (!checker.getSignaturesOfType(checker.getTypeAtLocation(binding), ts.SignatureKind.Call).length) {
      exportErrors.push(`${name}: ${key} must have a call signature`);
    }
  }
}
if (diagnostics.length || exportErrors.length) {
  for (const error of exportErrors) console.error(error);
  const host = {
    getCanonicalFileName: file => file,
    getCurrentDirectory: ts.sys.getCurrentDirectory,
    getNewLine: () => ts.sys.newLine,
  };
  for (const diagnostic of diagnostics) {
    console.error(ts.formatDiagnostics([diagnostic], host).trimEnd());
    if (diagnostic.file === publicSource && diagnostic.start !== undefined) {
      const { line } = publicSource.getLineAndCharacterOfPosition(diagnostic.start);
      console.error(api[line]);
    }
  }
  throw new Error("TypeScript validation failed");
}
const standardLibrary = dirname(ts.getDefaultLibFilePath({}));
for (const file of program.getSourceFiles()) {
  const input = realpathSync(file.fileName);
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
