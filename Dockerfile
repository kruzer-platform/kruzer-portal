# syntax=docker/dockerfile:1.7
# Multi-stage image of the Kruzer portal (Backstage backend serving the app).
# Everything builds inside Docker, so the result is the same on a Mac and in CI.
# No secrets at build time or in the image: configuration and credentials arrive as
# environment variables at runtime (CLAUDE.md, security rule 5).
#   docker buildx build --platform linux/arm64 -t kruzer-portal:dev .

ARG NODE_IMAGE=node:24.23.0-trixie-slim

# --- 1. packages: only package.json files, so the install layer is cached ----------
FROM ${NODE_IMAGE} AS packages
WORKDIR /app
COPY package.json yarn.lock backstage.json .yarnrc.yml ./
COPY .yarn ./.yarn
COPY packages packages
COPY plugins plugins
RUN find packages plugins -mindepth 2 -maxdepth 2 \! -name package.json -exec rm -rf {} +

# --- 2. build: install everything, type-check and bundle the backend ---------------
FROM ${NODE_IMAGE} AS build
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 g++ make \
 && rm -rf /var/lib/apt/lists/*
RUN corepack enable
WORKDIR /app
COPY --from=packages /app .
RUN yarn install --immutable
COPY . .
RUN yarn tsc && yarn --cwd packages/backend build
RUN mkdir -p packages/backend/dist/skeleton packages/backend/dist/bundle \
 && tar xzf packages/backend/dist/skeleton.tar.gz -C packages/backend/dist/skeleton \
 && tar xzf packages/backend/dist/bundle.tar.gz -C packages/backend/dist/bundle

# --- 3. prod-deps: production dependencies only (native modules built here) ---------
FROM ${NODE_IMAGE} AS prod-deps
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 g++ make \
 && rm -rf /var/lib/apt/lists/*
RUN corepack enable
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/.yarn ./.yarn
COPY --from=build /app/.yarnrc.yml /app/backstage.json /app/yarn.lock /app/package.json ./
COPY --from=build /app/packages/backend/dist/skeleton/ ./
RUN yarn workspaces focus --all --production && rm -rf "$(yarn cache clean)"

# --- 4. runtime: no compilers, non-root -------------------------------------------
FROM ${NODE_IMAGE}
# TechDocs local generator (runIn: local): mkdocs and its plugins, fully pinned.
COPY requirements-techdocs.txt /tmp/requirements-techdocs.txt
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 python3-venv \
 && rm -rf /var/lib/apt/lists/* \
 && python3 -m venv /opt/techdocs \
 && /opt/techdocs/bin/pip install --no-cache-dir -r /tmp/requirements-techdocs.txt \
 && rm /tmp/requirements-techdocs.txt
ENV PATH=/opt/techdocs/bin:$PATH

USER node
WORKDIR /app
ENV NODE_ENV=production
COPY --from=prod-deps --chown=node:node /app ./
COPY --from=build --chown=node:node /app/packages/backend/dist/bundle/ ./
COPY --chown=node:node app-config.yaml app-config.production.yaml catalog-info.yaml mkdocs.yml ./
COPY --chown=node:node catalog ./catalog
# Service templates: their catalog location and skeleton are read from disk.
COPY --chown=node:node templates ./templates
COPY --chown=node:node docs ./docs

EXPOSE 7007
CMD ["node", "packages/backend", "--config", "app-config.yaml", "--config", "app-config.production.yaml"]
