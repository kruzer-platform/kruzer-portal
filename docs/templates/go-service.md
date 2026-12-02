# Template: Go service

Creates an **agent-ready Go HTTP service** that runs on Kruzer: in the portal, **Create → Go service**, or through the platform MCP (`create_service`). Both go through the same scaffolder task.

## What you get

A repo in the organization with:

- a Go HTTP service: an example endpoint (`/hello`), `/healthz`, `/readyz` and Prometheus `/metrics`; optionally an **MCP endpoint** (`/mcp`) with an example tool;
- tests and lint, and **one verification command**: `make verify`;
- **`AGENTS.md`**: how to work in the repo, for people and agents;
- a `Dockerfile` (multi-arch, distroless, non-root, no secrets);
- **CI** (GitHub Actions): gitleaks, `make verify`, the image; on `main` it publishes `ghcr.io/<org>/<name>:<commit>` and points the `local` overlay to it;
- **Kubernetes manifests**: `deploy/base` (hardened pod, Service, Ingress, ServiceMonitor) and `deploy/overlays/local`;
- `catalog-info.yaml`, TechDocs, `.gitignore`, the gitleaks hook.

Once created, the platform deploys it on its own: Argo CD discovers the repo by its `kruzer-service` topic and deploys `deploy/overlays/local`.

## Visibility: public or private

The repo is **public by default**. On GitHub's **Free plan**:

| | Public | Private |
|---|---|---|
| Protect `main` (rulesets) | Yes | **No** (needs the Team plan) |
| GitHub Actions minutes | Unlimited | **Limited** monthly quota |
| Who can read the code | Anyone | The organization |

Choose **private** only if the code must not be visible. Moving to the **Team plan** is the path if private repos ever need `main` protection. Either way, the image in GHCR is private and the cluster pulls it with the platform's pull secret.

## How the template is tested

Every change to the template runs the **template test** in this repo's CI: it renders the template with Backstage's real `fetch:template` action (with and without `/mcp`), then runs the generated project's own checks: `make verify`, the image for both architectures, the manifests (kustomize + kubeconform) and gitleaks. If the mold is broken, everything it produces is broken.
