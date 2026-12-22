# kruzer-portal

The portal of Kruzer: a Backstage app with the service catalog, TechDocs, the service templates and the platform MCP.

- **Architecture and phase specs**: in [`kruzer-platform`](https://github.com/kruzer-platform/kruzer-platform) (`docs/architecture.md`, `specs/`).
- **Deployment**: `kruzer-platform` deploys the image this repo's CI publishes to GHCR (`ghcr.io/kruzer-platform/kruzer-portal:<commit SHA>`).
- **Working rules**: [`CLAUDE.md`](https://github.com/kruzer-platform/kruzer-portal/blob/main/CLAUDE.md).

## Develop locally

Requirements: Node 24 (`.nvmrc`) with corepack enabled, so the pinned Yarn (`.yarn/releases`) is used.

```sh
corepack enable
yarn install
yarn start          # app on http://localhost:3000, backend on :7007
```

Checks, the same ones CI runs:

```sh
yarn tsc
yarn lint:all
yarn test:all
```
<!-- risk-tier test, do not merge -->
