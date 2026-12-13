FROM node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8 AS build
WORKDIR /home/node
USER node
COPY --chown=node:node package*.json ./
COPY --chown=node:node npm-cache /home/node/.npm/_cacache
RUN --network=none npm ci --offline --ignore-scripts --strict-peer-deps --no-audit --no-fund && npm ls --all > /dev/null
COPY --chown=node:node *.tsx *.ts style.css index.html check.json components.txt sources.json build.mjs ./
COPY --chown=node:node copies copies
ENV GOMAXPROCS=2
RUN --network=none npm run build

FROM node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8
WORKDIR /app
COPY --from=build /home/node/dist dist
COPY fixture.mjs ./
USER node
CMD ["node", "fixture.mjs", "--container"]
