import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";

export const read = path => JSON.parse(readFileSync(path, "utf8"));
export const { revision, components } = read("sources.json");
const ids = readFileSync("components.txt", "utf8").trim().split(/\r?\n/);
assert.deepEqual(ids, Object.keys(components));
const paths = read("check.json").compilerOptions.paths;
assert.deepEqual(Object.keys(paths), ids.map(id => "@shared-components/" + id.replaceAll("_", "-")));

export function checkCopies() {
  assert.deepEqual(readdirSync("copies").sort(), ids);
  for (const [id, source] of Object.entries(components)) {
    const dir = "copies/" + id;
    const module = "@shared-components/" + id.replaceAll("_", "-");
    assert.deepEqual(paths[module], ["./" + dir + "/index.ts"]);
    // Hash the full copy, including CSS and declarations absent from the JS bundle.
    const hash = createHash("sha256");
    const names = readdirSync(dir).sort();
    for (const name of names) {
      const file = dir + "/" + name;
      const bytes = readFileSync(file);
      hash.update(name + "\0").update(createHash("sha256").update(bytes).digest());
    }
    assert.equal(hash.digest("hex"), source.sha256, id + " source mismatch");
    console.log(module, source.version, source.tree, source.sha256);
  }
}
