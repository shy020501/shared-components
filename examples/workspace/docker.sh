#!/bin/bash
# Run after isolated.sh, with only this host's offline npm cache in npm-cache/.
set -euo pipefail
project="sc15-workspace-$(node -p 'crypto.randomUUID()')"
image="$project:studio"
compose=(docker compose -p "$project")

resources() {
  local label="label=com.docker.compose.project=$project"
  docker ps -a --filter "$label" -q
  docker volume ls --filter "$label" -q
  docker network ls --filter "$label" -q
  docker image ls "$image" -q
}
echo "Project $project"
before=$(resources)
test -z "$before"
cleanup() {
  "${compose[@]}" down --volumes --remove-orphans
  if docker image inspect "$image" >/dev/null 2>&1; then docker image rm "$image"; fi
  after=$(resources)
  test -z "$after"
  echo "No project resources remaining"
}
trap cleanup EXIT
trap 'exit 1' INT TERM HUP
"${compose[@]}" build
"${compose[@]}" up --no-build --wait
container=$("${compose[@]}" ps -q studio)
test "$(docker inspect -f '{{.HostConfig.ReadonlyRootfs}} {{len .Mounts}}' "$container")" = "true 0"
"${compose[@]}" exec -T studio sh -ec '
  test "$(id -u)" -gt 0
  test "$(ls -A)" = "$(printf "dist\\nserve.mjs")"
  test "$(ls dist)" = "$(printf "index.html\\nlicenses.txt\\nmain.css\\nmain.js")"
  sha256sum dist/*
' > docker-digests.txt
sha256sum -c docker-digests.txt
address=$("${compose[@]}" port studio 8080)
node browser.mjs "http://$address"
