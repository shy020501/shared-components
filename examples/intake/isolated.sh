#!/usr/bin/env bash
# Run from the exported host. Only the Docker browser needs a host network.
set -euo pipefail
node_root=$(dirname "$(dirname "$(readlink -f "$(command -v node)")")")
sandbox=(bwrap --die-with-parent --unshare-pid --clearenv --dev /dev --proc /proc
  --tmpfs /tmp --ro-bind /usr /usr --ro-bind /bin /bin --ro-bind /lib /lib
  --ro-bind-try /lib64 /lib64 --ro-bind /etc /etc --ro-bind "$node_root" /node
  --setenv PATH /node/bin:/usr/bin:/bin --setenv HOME /tmp --setenv CI true
  --setenv GOMAXPROCS 2 --chdir /host)
browser=${CHROMIUM_PATH:-$(command -v chromium || command -v chromium-browser || command -v google-chrome)}
browser=$(readlink -f "$browser")
test -x "$browser"
runtime=(--ro-bind "$(dirname "$browser")" "$(dirname "$browser")"
  --setenv CHROMIUM_PATH "$browser" --ro-bind "$PWD/dist" /host/dist
  --ro-bind "$PWD/node_modules/playwright-core" /host/node_modules/playwright-core
  --ro-bind "$PWD/browser.mjs" /host/browser.mjs --ro-bind "$PWD/fixture.mjs" /host/fixture.mjs)

if [[ $# == 0 ]]; then
  "${sandbox[@]}" --unshare-net --bind "$PWD" /host --bind "$npm_config_cache" /cache \
    --setenv npm_config_cache /cache sh -ec '
      npm ci --offline --ignore-scripts --strict-peer-deps --no-audit --no-fund
      npm ls --all > /dev/null
      npm run build
      node check_fixture.mjs
    '
  exec "${sandbox[@]}" --unshare-net "${runtime[@]}" node browser.mjs
fi

[[ $1 == docker && $# == 1 ]]
project=sc15-intake-$(node -p 'require("node:crypto").randomBytes(8).toString("hex")')
compose=(docker compose -p "$project")
echo "$project"
empty_project() {
  local filter="label=com.docker.compose.project=$project" rows
  rows=$(docker ps -aq --filter "$filter")
  rows+=$(docker network ls -q --filter "$filter")
  rows+=$(docker volume ls -q --filter "$filter")
  rows+=$(docker image ls -q "$project-intake")
  test -z "$rows"
}
empty_project
cleanup() {
  "${compose[@]}" down --volumes --rmi local
  empty_project
  echo "$project cleaned"
}
trap cleanup EXIT
trap 'exit 1' INT TERM HUP
"${compose[@]}" build --no-cache
"${compose[@]}" up -d --no-build --wait
address=$("${compose[@]}" port intake 8080)
[[ $address =~ ^127\.0\.0\.1:[0-9]+$ ]]
echo "$address"
"${compose[@]}" exec -T intake sh -ec '
  test "$(id -u)" -gt 0
  test ! -w /app
  test "$(ls -A | sort | xargs)" = "dist fixture.mjs"
  test "$(ls -A dist | sort | xargs)" = "index.html licenses.txt main.css main.js"
'
"${sandbox[@]}" "${runtime[@]}" node browser.mjs "http://$address"
"${compose[@]}" stop intake
"${compose[@]}" logs --no-color intake | grep -F "Fixture stopped, TCP connections: 0"
