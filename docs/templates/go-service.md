# Template: Go service

Creates an **agent-ready Go HTTP service** that runs on Kruzer: in the portal, **Create → Go service**, or through the platform MCP (`create_service`). Both go through the same scaffolder task.

## What you get

A repo in the organization with:

- a Go HTTP service: an example endpoint (`/hello`), `/healthz`, `/readyz` and Prometheus `/metrics`; optionally an **MCP endpoint** (`/mcp`) with an example tool;
- tests and lint, and **one verification command**: `make verify`;
- **`AGENTS.md`**: how to work in the repo, for people and agents;
- a `Dockerfile` (multi-arch, distroless, non-root, no secrets);
- **CI** (GitHub Actions): gitleaks, `make verify`, the image, and one `ci` check that `main` requires; on `main` it publishes `ghcr.io/<org>/<name>:<commit>` and opens a **bump PR** that points the `local` and `staging` overlays to it;
- **`.github/CODEOWNERS`**: the platform's approver owns every path;
- **Kubernetes manifests**: `deploy/base` (hardened pod, Service, Ingress, ServiceMonitor) and one overlay per dev environment, `deploy/overlays/local` and `deploy/overlays/staging`;
- `catalog-info.yaml`, TechDocs, `.gitignore`, the gitleaks hook.

Once created, the platform deploys it on its own: Argo CD discovers the repo by its `kruzer-service` topic and each cluster deploys the overlay of its own environment (`deploy/overlays/<env>`).

## Who merges: the services rule

Right after creating the repo, the template's `kruzer:protect-repo` step protects `main` with the **services ruleset** (kruzer-platform ADR 0018): every change needs a PR, the `ci` check green and **an approving review from the code owner**, with no bypass for anyone. Agents open PRs and may review them, but only the code owner's approval merges. The step also turns on auto-merge (squash only) and lets the CI open PRs, and only then sets the `kruzer-service` topic that makes Argo CD deploy the repo. If it fails, the creation task fails and the repo stays without the topic, so it is never deployed unprotected: repair it with `make protect-main REPO=<name>` in kruzer-platform (and set the topic), or delete it.

Deploys follow the same rule. A merge to `main` builds the image and the CI opens a **bump PR** (label `deploy-bump`) that changes only `newTag`, to the same commit in both dev overlays (checked by `scripts/check-bump.sh`); the CI posts its `ci` status itself, since GitHub runs no workflows for PRs opened with `GITHUB_TOKEN`. Every CI run of a bump PR (branch `deploy/bump-*` or label `deploy-bump`) checks it again, so a commit pushed to it later that changes anything else turns `ci` red. Once the code owner approves it, it merges itself and the service is **deployed about 3 minutes after the approval**; the merged bump builds no new image and opens no new bump. A newer bump closes the older ones (re-running an old run of `main` would open a bump to an older image: don't). The CI may post `ci` itself because the check is bound to GitHub Actions and the agents' App has no `workflows` permission, so agents cannot write a workflow that posts it.

## Public repos only

Services are **public**. On GitHub's **Free plan** a private repo cannot carry a ruleset, so it could not get the services rule: the template no longer offers private repos, and `kruzer:protect-repo` refuses one. Private services come with the **Team plan** (a pending platform decision). The image in GHCR is private either way, and the cluster pulls it with the platform's pull secret.

## How the template is tested

Every change to the template runs the **template test** in this repo's CI: it renders the template with Backstage's real `fetch:template` action (with and without `/mcp`), then runs the generated project's own checks: `make verify`, the image for both architectures, the manifests (kustomize + kubeconform), gitleaks, and the merge rules (the CI never pushes to `main`, `CODEOWNERS` names the approver, `check-bump.sh` accepts only the same `newTag` bump in both dev overlays and refuses every other change). The render test also runs the CI's own bump script and checks that merging its bump builds no new image. If the mold is broken, everything it produces is broken.
