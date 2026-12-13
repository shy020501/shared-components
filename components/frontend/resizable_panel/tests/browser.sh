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
  # An archive may live alongside the original checkout. Start with an empty
  # namespace and expose only system runtimes, the isolated tools and this host.
  chrome=$(readlink -f "$chrome")
  npm_root=$(dirname "$(dirname "$(readlink -f "$(command -v npm)")")")
  bwrap --die-with-parent --unshare-net --unshare-pid --clearenv --dev /dev --proc /proc \
    --ro-bind /usr /usr --ro-bind /bin /bin --ro-bind /lib /lib --ro-bind-try /lib64 /lib64 \
    --ro-bind-try /etc/fonts /etc/fonts --ro-bind-try /etc/ld.so.cache /etc/ld.so.cache \
    --ro-bind-try /var/cache/fontconfig /var/cache/fontconfig \
    --ro-bind "$(dirname "$chrome")" "$(dirname "$chrome")" \
    --ro-bind "$(readlink -f "$(command -v node)")" /runtime/node \
    --ro-bind "$npm_root" /runtime/npm --ro-bind "$work/tools" /tools \
    --bind "$consumer" /consumer --chdir /consumer --tmpfs /tmp \
    --ro-bind "$work/cache" /cache --setenv npm_config_cache /cache \
    --setenv TMPDIR /tmp --setenv HOME /consumer --setenv CI true \
    --setenv PATH /runtime:/usr/bin:/bin --setenv LANG C.UTF-8 \
    bash -euc '
      test ! -e "$1/registry.yaml"
      test ! -e "$1/components/frontend/resizable_panel/src/ResizablePanel.tsx"
      test ! -e "$4" && test ! -e "$5"
      test "$(readlink /proc/self/ns/net)" != "$2"
      node /runtime/npm/bin/npm-cli.js ci --ignore-scripts --strict-peer-deps --offline
      node /runtime/npm/bin/npm-cli.js ls --all
      node /tools/node_modules/typescript/bin/tsc
      node /tools/browser.mjs "$3"
    ' -- "$repo" "$(readlink /proc/self/ns/net)" "$chrome" "$work/inputs" "$HOME"
done
