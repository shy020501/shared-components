#!/bin/sh
# Run from the component directory with Docker Compose and build + Hatchling.
set -eu
project="sc13-storage-$(python -c 'import secrets; print(secrets.token_hex(8))')"
work=$(mktemp -d)
compose() {
    docker compose -p "$project" -f "$work/compose.yaml" "$@"
}
cleanup() {
    result=$?
    trap - EXIT
    failed=0
    if [ "$result" -ne 0 ]; then
        echo "probe failed (exit $result)" >&2
    fi
    if [ -f "$work/compose.yaml" ]; then
        compose down --volumes --remove-orphans || failed=1
        if images=$(docker image ls -q "$project:probe"); then
            if [ -n "$images" ]; then
                docker image rm "$project:probe" || failed=1
            fi
        else
            failed=1
        fi
    fi
    python -c 'import shutil, sys; shutil.rmtree(sys.argv[1])' "$work" || failed=1
    if [ "$failed" -ne 0 ]; then
        echo "cleanup failed for $project" >&2
        if [ "$result" -eq 0 ]; then result=1; fi
    fi
    exit "$result"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM
mkdir -p "$work/context/volume"
python -m build --wheel --no-isolation --outdir "$work/context" .
cp tests/transfer.py "$work/context"
cat > "$work/context/Dockerfile" <<'EOF'
FROM python:3.13-slim
COPY --chown=10001:10001 *.whl transfer.py /consumer/
COPY --chown=10001:10001 volume /volume
USER 10001:10001
ENV PIP_NO_CACHE_DIR=1
WORKDIR /consumer
RUN python -m venv env && env/bin/python -m pip install --no-index *.whl && env/bin/python -m pip check
WORKDIR /volume
ENTRYPOINT ["/consumer/env/bin/python", "-I", "-B", "/consumer/transfer.py"]
EOF
cat > "$work/compose.yaml" <<EOF
services:
  consumer:
    build:
      context: ./context
      network: none
    image: $project:probe
    network_mode: none
    read_only: true
    cap_drop: [ALL]
    mem_limit: 256m
    memswap_limit: 256m
    volumes: [data:/volume]
volumes:
  data: {}
EOF
compose build
status=0
compose run --rm --no-deps consumer interrupt || status=$?
test "$status" = 73
compose run --rm --no-deps consumer recover
compose run --rm --no-deps consumer 64
compose run --rm --no-deps consumer 1024
