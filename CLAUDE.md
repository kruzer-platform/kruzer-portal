# kruzer-portal

Portal of the **Kruzer** platform, an AI software factory: people and AI agents build, deploy and operate software through the same path. People hold the helm; agents execute.

This repo is the **Backstage app**: its code and configuration, plugins, the service templates (the factory's molds) and the **platform MCP** (`plugins/kruzer-backend`). Its CI builds an image that `kruzer-platform` deploys with Argo CD.

- Architecture, decisions and phase specs live in **`kruzer-platform`**: `docs/architecture.md` and `specs/phase-N/{spec,plan,tasks}.md`. Read them before proposing any design. This repo has no specs of its own.
- **Scope**: implement only the phase of the current spec. Future phases are context, not work. If something seems worth bringing forward, propose it in the plan and wait for approval.

## How we work (lightweight SDD)

1. For each phase, read the spec and `docs/architecture.md` in `kruzer-platform`.
2. The plan and tasks of the phase (in `kruzer-platform`) say what this repo gets. **Do not implement anything until the plan is approved.**
3. Execute one task at a time: implement → verify → commit. Mark the task as done in `kruzer-platform/specs/phase-N/tasks.md`.
4. **If an architecture decision comes up that is not in the spec or in `docs/architecture.md`, stop and ask.**
5. If the spec and reality clash (a tool does not behave as expected), document it in the phase's `plan.md` and ask before changing approach.

## Knowledge base

Decisions and lessons live in **`kruzer-platform`**, in one place for every repo: `docs/decisions/` (ADRs, the why) and `docs/lessons/` (what went wrong, and what now prevents it). Their rules are in `kruzer-platform`'s `CLAUDE.md`, "Knowledge base"; they apply here too.

- **Before starting a task, read the lessons for the area you touch** (`portal`, `templates`, `ci`, `git`…): the index in `kruzer-platform/docs/lessons/README.md`, or `grep -ril <keyword> ../kruzer-platform/docs/lessons`.
- **If you solved a non-obvious problem here, add a lesson in `kruzer-platform`** in a PR there, linked from this repo's PR. The same for an ADR when a decision is made or changed.
- **Test the portal as the cluster serves it**: a non-localhost hostname over plain HTTP (no secure context, lesson 0023), with the production config.
- **Always branch from an up-to-date `origin/main`**: `git fetch origin && git switch -c <branch> origin/main`.

## Git workflow

- **`main` is protected** (a ruleset applied with `make protect-main REPO=kruzer-portal` from `kruzer-platform`): no direct pushes; changes land through pull requests with CI green.
- **Who merges, by risk**:
  - **Claude may squash-merge its own PR** once CI is green, **only if every changed file is documentation**: `docs/**` or another `*.md` file, **except `CLAUDE.md` and `AGENTS.md`** (they define the rules), and except anything under `templates/` (a template's docs are part of what it generates). Check the list with `gh pr diff <n> --name-only` right before merging.
  - **Juank merges everything else**: code, configuration, templates, the Dockerfile, CI, hooks, security configuration (`.gitleaks.toml`, `.gitignore`) and the rules. A PR that mixes both is Juank's.
- **One branch and one PR per group of related tasks**. Branch names: `phase-N/<short-topic>`. **Squash merge.**
- Commits follow Conventional Commits (`feat:`, `fix:`, `chore:`, `docs:`).
- A merge here does not deploy anything: the cluster runs the image tag pinned in `kruzer-platform`. A new image reaches the cluster through a version bump PR there.

## Technical principles

- **Pinned versions**: Backstage (`backstage.json`), every dependency (`yarn.lock`), Node (`.nvmrc` and the Dockerfile), base images and CI actions (by SHA). Never `latest`.
- **Configuration in one place**: the organization, domain and URLs come from the environment (variables set by the Argo CD app in `kruzer-platform`), never hardcoded in `app-config*.yaml` or in the templates.
- **New backend system** only. Prefer plugins Backstage ships; write our own only when nothing exists.
- **Two interfaces, one platform**: every capability is one backend action. The UI and the MCP call the same action; never two implementations.
- **Templates are the factory's mold**: whatever they generate must pass its own `make verify`, build its image and validate its manifests. The template test in CI guarantees it.
- **Multi-arch images** (`linux/arm64` and `linux/amd64`), non-root, read-only friendly.
- **Open source and self-hosted first.**
- **Language: everything in English** — code, names, comments, commits, PRs, docs.

## Security rules (mandatory, no exceptions)

The repo is public: the history must stay clean, and nothing sensitive may ever be committed.

1. **Never write secret values** in files, commits, PRs, issues or messages. `app-config*.yaml` only holds references (`${ENV_VAR}`); values arrive through External Secrets in the cluster.
2. **`.gitignore` from the first commit**: `.env*`, keys (`*.pem`, `*.key`), kubeconfigs and any local credentials file.
3. **gitleaks** as a pre-commit hook and as a CI job on every PR. If gitleaks fails, nothing is committed.
4. **Never print secrets** in scripts, tests or CI.
5. **Images without secrets inside**: secrets are injected at runtime, never at build time.
6. **CI on GitHub-hosted runners** (not self-hosted). Do not use `pull_request_target`.
7. **Templates generate repos with the same base**: `.gitignore`, gitleaks hook and CI job, no secrets, hardened pods.
8. If a secret leaks: report it immediately so it can be rotated. Removing it from history is not enough.

## Verification

Before considering a task done:
- `yarn tsc`, `yarn lint:all` and `yarn test:all` pass.
- The template test passes (once the Go template exists).
- gitleaks finds nothing.
- The image builds for both architectures.
- CI is green on the PR.
