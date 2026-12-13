FROM node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8 AS frontend
USER node
WORKDIR /home/node
COPY --chown=node:node package*.json check.json vitest.config.mjs *.tsx *.css *.d.ts index.html ./
COPY --chown=node:node copies copies
COPY --chown=node:node npm-cache /home/node/.npm/_cacache
ENV GOMAXPROCS=2
COPY isolation.sh /isolation.sh
RUN --network=none sh /isolation.sh
RUN --network=none npm ci --offline --ignore-scripts --strict-peer-deps --no-audit --no-fund && npm ls --all > /dev/null && npm run build

FROM python:3.13-slim@sha256:168d3a5d10f2152f8e8d77b6843ac82c22a846cfefeef7afdf9aa630404e82a7 AS packages
USER 10001:10001
COPY wheels /wheels
COPY requirements.lock /
COPY isolation.sh /isolation.sh
RUN --network=none sh /isolation.sh
RUN --network=none python -m venv /tmp/env && /tmp/env/bin/pip install --no-index --find-links /wheels --require-hashes -r /requirements.lock && /tmp/env/bin/pip check

FROM packages AS verification
WORKDIR /app
COPY --from=frontend /home/node/dist web/dist/host
COPY verify.py server.py ./
RUN --network=none /tmp/env/bin/python -B verify.py

FROM python:3.13-slim@sha256:168d3a5d10f2152f8e8d77b6843ac82c22a846cfefeef7afdf9aa630404e82a7
COPY --from=verification /tmp/env /tmp/env
WORKDIR /app
COPY --from=verification /app/web/dist/host static
COPY runtime.py server.py ./
USER 10001:10001
CMD ["/tmp/env/bin/python", "-B", "runtime.py"]
