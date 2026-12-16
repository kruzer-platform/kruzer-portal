# kruzer-portal

Portal of the **Kruzer** platform, an AI software factory: people and AI agents build, deploy and operate software through the same path. People hold the helm; agents execute.

This repo is the **Backstage app**: its code and configuration, plugins, the service templates (the factory's molds) and the **platform MCP** (`plugins/kruzer-backend`). Its CI builds an image that `kruzer-platform` deploys with Argo CD.

- Architecture, decisions and phase specs live in **`kruzer-platform`**: `docs/architecture.md` and `specs/phase-N/{spec,plan,tasks}.md`. Read them before proposing any design. This repo has no specs of its own.
- **Scope**: implement only the phase of the current spec. Future phases are context, not work. If something seems worth bringing forward, propose it in the plan and wait for approval.

## How we work (lightweight SDD)

1. For each phase, read the spec and `docs/architecture.md` in `kruzer-platform`.
2. The plan and tasks of the phase (in `kruzer-platform`) say what this repo gets. **Do not implement anything until the plan is approved.**
3. Execute one task at a time: implement → verify → commit. Before marking a task done in `kruzer-platform/specs/phase-N/tasks.md`, run the **`qa`** subagent on its "Verify" lines: a task is never marked `[x]` with any ❌ (👤 items go to Juank). At phase close, `qa` produces the acceptance criteria table.
4. **If an architecture decision comes up that is not in the spec or in `docs/architecture.md`, stop and ask.**
5. If the spec and reality clash (a tool does not behave as expected), document it in the phase's `plan.md` and ask before changing approach.

## Before opening a PR

The full flow is the **`open-pr`** skill. Required:

1. **`verifier`** (`make verify-pr`: tsc, lint and tests in the pinned Node container, gitleaks, risk tiers): no `FAIL`.
2. **`reviewer`** on the diff at `"$(git rev-parse --git-dir)/review.diff"` (works in worktrees): no blockers; should-fix items fixed or answered.
3. **`security-reviewer`** on the same diff, **only for PRs expected to be `risk:high`** (the verifier prints the tier; `unknown` counts as high): no blockers.
4. The PR uses the template: expected risk tier, the reviewers' summary lines and, for high, "what to look at".

## Token use

- **Trim command output**: `| tail -n 40`, `| grep -E 'error|FAIL'`, quiet flags (`-q`, `--silent`, `yarn install >/dev/null`). Read only the failing part of a log (`gh run view --log-failed | tail`).
- **Read large files by ranges**: find the place with `grep -n`, then read those lines (`yarn.lock` and generated files are never read whole).
- **One session per task or PR**. What the next one needs goes into the repos (`tasks.md`, `plan.md`, a lesson), not the chat.
- Long, occasional recipes are skills (`.claude/skills/`): `open-pr`, `see-check-fail`. Keep this file short.

## Knowledge base

Decisions and lessons live in **`kruzer-platform`**, in one place for every repo: `docs/decisions/` (ADRs, the why) and `docs/lessons/` (what went wrong, and what now prevents it). Their rules are in `kruzer-platform`'s `CLAUDE.md`, "Knowledge base"; they apply here too.

- **Before starting a task, read the lessons for the area you touch** (`portal`, `templates`, `ci`, `git`…): the index in `kruzer-platform/docs/lessons/README.md`, or `grep -ril <keyword> ../kruzer-platform/docs/lessons`.
- **If you solved a non-obvious problem here, add a lesson in `kruzer-platform`** in a PR there, linked from this repo's PR. The same for an ADR when a decision is made or changed.
- **Test the portal as the cluster serves it**: a non-localhost hostname over plain HTTP (no secure context, lesson 0023), with the production config.
- **Always branch from an up-to-date `origin/main`**: `git fetch origin && git switch -c <branch> origin/main`.

## Git workflow

- **`main` is protected** (a ruleset applied with `make protect-main REPO=kruzer-portal` from `kruzer-platform`): no direct pushes; changes land through pull requests with CI green.
- **Who merges, by risk tier** (ADR 0017 in `kruzer-platform`): the `risk-tier` CI check labels every PR `risk:low`, `risk:medium` or `risk:high` by the paths it touches (`.github/risk-tiers`; unlisted paths are high; `make risk-check` tests the rules). low and medium: Claude enables auto-merge once CI is green and the reviewers have no blockers. **high: never auto-merge**; Juank reviews, adds `human-approved` and merges. **Claude never adds `human-approved`**: Claude Code acts with Juank's GitHub identity, so this is a trust rule. Details: skill `open-pr`.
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
6. **CI on GitHub-hosted runners** (not self-hosted). Do not use `pull_request_target`, with one exception: a job that never checks out, builds or runs the pull request's code and only reads its metadata through the API (today only `risk-tier`, ADR 0017 in `kruzer-platform`). Any such job is high risk.
7. **Templates generate repos with the same base**: `.gitignore`, gitleaks hook and CI job, no secrets, hardened pods.
8. If a secret leaks: report it immediately so it can be rotated. Removing it from history is not enough.

## Verification

Before considering a task done:
- `yarn tsc`, `yarn lint:all` and `yarn test:all` pass.
- The template test passes (once the Go template exists).
- gitleaks finds nothing.
- The image builds for both architectures.
- Every new or changed check was seen failing once for the right reason (skill `see-check-fail`, lesson 0017 in `kruzer-platform`).
- CI is green on the PR.
