#!/bin/sh
# Run from the component directory in a Linux validation checkout.
set -eu
component=$(pwd -P)
root=$(cd ../../.. && pwd -P)
case "${TMPDIR:-/tmp}/" in "$root/"*) echo "Use an external TMPDIR" >&2; exit 1;; esac
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
umask 022
export CI=true
export CHROMIUM_PATH="${CHROMIUM_PATH:-$(command -v google-chrome || command -v chromium)}"
export npm_config_cache="$work/cache"
mkdir "$work/cache" "$work/tools" "$work/component"
cp "$root"/package*.json "$work/tools/"
cp -R README.md package.json src "$work/component/"
(cd "$work/tools" && npm ci --ignore-scripts --strict-peer-deps)
for mode in source package; do
  host="$work/$mode"
  mkdir -p "$host/tests"
  cp "$root"/package*.json "$host/"
  cp -R examples "$host/"
  cp tests/browser.mjs tests/entry.mjs tests/host.tsx "$host/tests/"
  if [ "$mode" = source ]; then
    cp -R src "$host/"
    paths='{"@shared-components/file-preview":["./src/index.ts"]}'
  else
    (cd "$work/component" && npm pack --offline --ignore-scripts --pack-destination "$host")
    paths='{}'
  fi
  cat > "$host/tsconfig.json" <<CONFIG
{"compilerOptions":{"strict":true,"noEmit":true,"module":"ESNext","moduleResolution":"Bundler",
 "target":"ES2022","jsx":"react-jsx","paths":$paths},"include":["examples","tests/host.tsx"]}
CONFIG
  echo "Chrome · $mode"
  bwrap --die-with-parent --unshare-net --unshare-pid --ro-bind / / --dev /dev --proc /proc \
    --tmpfs "$root" --tmpfs "$work/component" --tmpfs "$work/tools" \
    --bind "$host" "$host" --bind "$work/cache" "$work/cache" --chdir "$host" \
    --dir /dev/scratch --setenv TMPDIR /dev/scratch --setenv HOME "$host" sh -ec '
      test ! -e "$1/package.json"
      test "$(readlink /proc/self/ns/net)" != "$2"
      if [ "$3" = package ]; then
        npm install --offline --package-lock-only --ignore-scripts --strict-peer-deps ./*.tgz
      fi
      npm ci --offline --ignore-scripts --strict-peer-deps
      npm ls --offline --all > dependencies.txt
      node_modules/.bin/tsc -p tsconfig.json
      node_modules/.bin/esbuild tests/entry.mjs --format=esm --bundle --jsx=automatic --outfile=main.js
      node tests/browser.mjs
    ' sh "$component" "$(readlink /proc/self/ns/net)" "$mode"
done
