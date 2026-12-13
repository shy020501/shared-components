FROM node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8 AS build
USER node
WORKDIR /home/node
COPY --chown=node:node package*.json check.json components.txt sources.json sources.mjs build.mjs ./
COPY --chown=node:node *.tsx *.ts model.test.mjs workspace.css index.html ./
COPY --chown=node:node copies copies
COPY --chown=node:node npm-cache .npm/_cacache
RUN --network=none npm ci --offline --ignore-scripts --strict-peer-deps --no-audit --no-fund && npm ls --offline --all && npm run build

FROM node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8
WORKDIR /app
COPY --from=build /home/node/dist dist
COPY serve.mjs .
USER node
CMD ["node", "serve.mjs", "--container"]
