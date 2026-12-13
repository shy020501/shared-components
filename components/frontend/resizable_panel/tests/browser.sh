#!/usr/bin/env bash
# Run from the component directory with the repository's validation tools.
set -euo pipefail
umask 022
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
repo=$(cd ../../.. && pwd -P)
export CI=true npm_config_cache="$work/cache"
chrome=${CHROMIUM_PATH:-$(command -v chromium || command -v chromium-browser || command -v google-chrome)}
mkdir "$work"/{tools,inputs}
cp "$repo"/package*.json tests/browser.mjs "$work/tools"
cp package*.json "$work/inputs"
for dir in tools inputs; do
  (cd "$work/$dir" && npm ci --ignore-scripts --strict-peer-deps)
done

for method in package source_copy; do
  consumer="$work/$method"
  mkdir "$consumer"
  cp -r examples "$consumer/"
  node --input-type=module - "$consumer" "$method" <<'JS'
import { readFileSync, writeFileSync } from "node:fs";
const [dir, mode] = process.argv.slice(2);
const component = JSON.parse(readFileSync("package.json"));
const dependencies = Object.fromEntries(["react", "react-dom", "@types/react", "@types/react-dom"]
  .map(k => [k, component.devDependencies[k]]));
const paths = {};
if (mode === "source_copy") {
  Object.assign(dependencies, component.dependencies);
  paths[component.name] = ["./src/index.ts"];
} else {
  dependencies[component.name] = "file:./component.tgz";
}
writeFileSync(dir + "/package.json", JSON.stringify({ private: true, type: "module", dependencies }));
writeFileSync(dir + "/tsconfig.json", JSON.stringify({
  compilerOptions: { strict: true, noEmit: true, target: "ES2022", module: "ESNext",
    moduleResolution: "Bundler", jsx: "react-jsx", paths },
  include: ["examples"]
}));
JS
  if [[ $method == package ]]; then
    archive=$(npm pack --silent --offline --ignore-scripts --pack-destination "$consumer")
    mv "$consumer/$archive" "$consumer/component.tgz"
  else
    cp -r src "$consumer/"
  fi
  (cd "$consumer" && npm install --package-lock-only --ignore-scripts --strict-peer-deps)
  echo "Chrome · $method"
  bwrap --die-with-parent --unshare-net --unshare-pid --ro-bind / / --dev /dev --proc /proc \
    --tmpfs "$repo" --tmpfs "$work/inputs" --bind "$consumer" "$consumer" --chdir "$consumer" \
    --dir /dev/panels --setenv TMPDIR /dev/panels --setenv HOME "$consumer" \
    bash -euc '
      test ! -e "$1/registry.yaml"
      test "$(readlink /proc/self/ns/net)" != "$2"
      npm ci --ignore-scripts --strict-peer-deps --offline
      npm ls --all
      node "$3/node_modules/typescript/bin/tsc"
      node "$3/browser.mjs" "$4"
    ' -- "$repo" "$(readlink /proc/self/ns/net)" "$work/tools" "$chrome"
done
