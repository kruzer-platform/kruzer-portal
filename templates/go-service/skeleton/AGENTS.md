# AGENTS.md — ${{ values.name }}

How to work in this repo, for people and AI agents. Read it before changing anything.

**${{ values.name }}**: ${{ values.description }}

A Go HTTP service created from the Kruzer "Go service" template. It runs on the Kruzer platform: Argo CD deploys it from this repo, Prometheus scrapes its metrics, and the portal (Backstage) shows its pods, deploy status, links and docs.

## Commands

| Command | What it does |
|---|---|
| `make verify` | **The single verification command**: format check, `go vet`, golangci-lint and tests with the race detector. It must pass before every PR; CI runs the same. |
| `make run` | Runs the service on `:8080` |
| `make test` | Tests only |
| `make lint` | golangci-lint only (pinned version, run with `go run`: no install needed) |
| `make build` / `make image` | Binary in `bin/server` / container image |

Requirement: Go (version in `go.mod`). Nothing else.

## Layout

```
cmd/server/          main: config from env, routes, graceful shutdown
internal/httpapi/    HTTP API: handlers, /healthz, /readyz, /metrics (+ tests)
{% if values.withMcp %}internal/mcpserver/  MCP endpoint at /mcp: tools for agents (+ tests)
{% endif %}deploy/base/         Kubernetes manifests that do not depend on the environment
deploy/overlays/     one folder per environment: only the differences (image tag, sizing)
docs/                TechDocs, shown in the portal
catalog-info.yaml    the service in the portal's catalog
```

## Conventions

- **Handlers** live in `internal/httpapi`, with a test next to them (`net/http/httptest`). Every route goes through `instrument`, so it gets request metrics.
{% if values.withMcp %}- **MCP tools** live in `internal/mcpserver`. A tool calls the same code as the HTTP API: never two implementations of one behavior.
{% endif %}- **Configuration from environment variables** only (for example `PORT`). Secrets too: they arrive as environment variables or files at runtime (External Secrets), never in code, images or Git.
- **Logs**: `log/slog` in JSON to stdout, with fields instead of formatted strings.
- **Errors** are returned, not ignored: golangci-lint (errcheck, gosec) enforces it.
- Keep dependencies few. If you add one, `go mod tidy` and commit `go.sum`.

## Deployment

- A merge to `main` makes CI build and push `ghcr.io/${{ values.org }}/${{ values.name }}:<commit SHA>` (amd64 + arm64) and open a **bump PR** (label `deploy-bump`) that sets that same tag in both dev overlays, `deploy/overlays/local/kustomization.yaml` and `deploy/overlays/staging/kustomization.yaml`; `scripts/check-bump.sh` makes sure it changes both and nothing else. Once the code owner approves it, it merges itself and Argo CD deploys it within minutes. **Never edit `newTag` by hand**, never push to a `deploy/bump-*` branch, and never re-run an old CI run of `main` (it would open a bump to an older image).
- `deploy/base` holds everything that does not depend on the environment and **never an image tag**. The namespace and the Ingress host are set by the platform.
- **Another environment** (for example `prod`) is a new overlay, `deploy/overlays/prod/`, with `resources: [../../base]` and its own `newTag`. Promoting a version is a PR that sets there a SHA already running in the dev environments (`local`, `staging`): the same image, never rebuilt. A PR to `prod` needs a human's approval.
- The pod is hardened (non-root, read-only root filesystem, no capabilities, no Kubernetes API token, resource limits). Keep it that way: if something needs to write, use an `emptyDir` volume.

## Security rules (mandatory)

1. **Never write secret values** in files, commits, PRs, issues or messages.
2. **gitleaks** runs in the pre-commit hook (`git config core.hooksPath .githooks`) and in CI. If it fails, nothing is committed.
3. **Never print secrets** in code, tests, logs or CI.
4. **Images without secrets**: the Dockerfile never receives one.
5. If a secret leaks: report it so it can be rotated. Removing it from the history is not enough.

## Pull requests

- **`main` only changes through a PR**: the `ci` check must be green and the code owner (`.github/CODEOWNERS`) must approve it. Nobody can push to `main` or bypass the rule, people and agents alike.
- **Agents** open PRs with their own identity (`kruzer-agents[bot]`) and may review them, but only the code owner's approval merges. An agent never merges, never edits `.github/` or the CI to get around a check, and never edits `newTag`.
- One topic per PR, with a description of what and why.
- **End a fix with a lesson**: in the PR description, the symptom, the root cause and what now prevents it from happening again (a test, a check). If it applies beyond this repo, say so: it becomes a platform lesson.
- `make verify` green locally, then CI green, before asking for a merge.
- Commits follow Conventional Commits (`feat:`, `fix:`, `chore:`, `docs:`).
