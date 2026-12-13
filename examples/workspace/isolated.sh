#!/bin/bash
# Run in a fresh extracted host with copies/ and a dedicated, populated npm cache.
set -euo pipefail
node_root=$(node -p 'require("node:path").dirname(require("node:path").dirname(process.execPath))')
chrome=$(readlink -f "${CHROMIUM_PATH:?}")
common=(bwrap --die-with-parent --unshare-pid --unshare-net --clearenv
  --proc /proc --dev /dev --tmpfs /tmp --ro-bind /usr /usr --ro-bind /bin /bin
  --ro-bind /lib /lib --ro-bind /lib64 /lib64 --ro-bind "$node_root" /node
  --setenv PATH /node/bin:/usr/bin:/bin --setenv HOME /tmp --setenv CI true
  --setenv TMPDIR /tmp --setenv GOMAXPROCS 2 --chdir /app)

"${common[@]}" --bind "$PWD" /app --bind "${npm_config_cache:?}" /cache \
  --setenv npm_config_cache /cache sh -ec '
    test ! -e .git && test ! -e registry.yaml || exit 1
    npm ci --offline --ignore-scripts --strict-peer-deps --no-audit --no-fund
    npm ls --offline --all
    npm run build
    sha256sum dist/*
  '

# The second namespace only sees the static output, server and test driver.
"${common[@]}" --ro-bind /etc/fonts /etc/fonts --ro-bind "$(dirname "$chrome")" /chrome \
  --setenv CHROMIUM_PATH "/chrome/$(basename "$chrome")" \
  --ro-bind "$PWD/dist" /app/dist --ro-bind "$PWD/serve.mjs" /app/serve.mjs \
  --ro-bind "$PWD/browser.mjs" /app/browser.mjs \
  --ro-bind "$PWD/node_modules/playwright-core" /app/node_modules/playwright-core \
  sh -ec '
    for input in copies .git components Workspace.tsx package.json node_modules/react /cache; do
      test ! -e "$input"
    done
    node browser.mjs
  '
