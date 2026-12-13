#!/bin/sh
# Executed inside both fresh build stages, before installing either lock.
set -eu
test "$(id -u)" -gt 0
command -v find > /dev/null
test -z "$(find / -xdev \( -name .git -o -path '*/objects/pack' -o -name host.tar \
  -o -name registry.yaml -o -path '*/examples/web/prepare.py' -o -path '*/components/services/authentication' \
  -o -path '*/components/frontend/app_layout' \) -print -quit 2>/dev/null)"
echo "No Git repository, source checkout or host archive in build stage"
