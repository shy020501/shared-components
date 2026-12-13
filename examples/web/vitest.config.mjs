import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const { paths } = JSON.parse(readFileSync("check.json")).compilerOptions;
export default {
  resolve: { alias: Object.fromEntries(Object.entries(paths).map(([key, [file]]) => [key, resolve(file)])) },
  test: { allowOnly: false },
};
