#!/usr/bin/env bash
# Every check before a PR (CLAUDE.md, "Before opening a PR"), one line per step:
#   OK | SKIP (<why>) | FAIL (exit N; full log: <path>) + the first lines of its output.
# A step's result is its exit code, never its text. The excerpt drops colour codes for
# reading only. Full logs: "$(git rev-parse --git-dir)/verify-pr/".
# yarn runs in the pinned Node container (.nvmrc): the Mac may have another Node.
# The last line is the risk tier the PR is expected to get (.github/risk-tiers on origin/main).
# Usage: make verify-pr [VERIFY_PR_LINES=15]
set -euo pipefail
cd "$(dirname "$0")/.."

lines="${VERIFY_PR_LINES:-15}"
log_dir="$(git rev-parse --absolute-git-dir)/verify-pr"
mkdir -p "$log_dir"
failed=0
node_image="node:$(sed 's/^v//' .nvmrc)-bookworm"

# The first $lines lines of a log, without colour codes (awk: no pipe, lesson 0003).
excerpt() {
  awk -v n="$lines" '{ gsub(/\033\[[0-9;]*[A-Za-z]/, "") } /^[[:space:]]*$/ { next }
    { print "      " $0; if (++c >= n) exit }' "$1"
}

# step <name> <command...>: runs the command with its output in the step's log.
step() {
  local name="$1" log="$log_dir/$1.log" rc=0
  shift
  "$@" >"$log" 2>&1 || rc=$?
  if [ "$rc" -eq 0 ]; then
    printf 'OK    %s\n' "$name"
  else
    printf 'FAIL  %s (exit %s; full log: %s)\n' "$name" "$rc" "$log"
    excerpt "$log"
    failed=$((failed + 1))
  fi
}

# in_node <command>: runs a shell command in the pinned Node container, on this checkout.
in_node() {
  docker run --rm -v "$PWD":/w -w /w -e CI=true "$node_image" sh -c "corepack enable && $1"
}

# Paths this PR changes: committed on the branch, plus uncommitted and untracked work.
changed="$( { git diff --name-only origin/main...HEAD
              git diff --name-only HEAD
              git ls-files --others --exclude-standard; } | sort -u)"

if docker info >/dev/null 2>&1; then
  step install in_node 'yarn install --immutable'
  if [ "$failed" -eq 0 ]; then   # install is the first step: any failure so far is its own
    step tsc in_node 'yarn tsc'
    step lint in_node 'yarn lint:all'
    step test in_node 'yarn test:all'
  else
    printf 'SKIP  tsc, lint, test (install failed)\n'
  fi
else
  printf 'FAIL  docker (the daemon does not answer: install, tsc, lint and test did not run)\n'
  failed=$((failed + 1))
fi

step gitleaks make --no-print-directory scan
step risk-check make --no-print-directory risk-check

if grep -E '^templates/' <<<"$changed" >/dev/null; then
  printf 'SKIP  template-test (runs in CI, job "Template test": it must be green before merging)\n'
else
  printf 'SKIP  template-test (no change under templates/)\n'
fi

# Expected risk tier, with the rules CI uses (from origin/main, ADR 0017 in kruzer-platform).
tier=""
if git show origin/main:.github/risk-tiers >"$log_dir/risk-tiers" 2>/dev/null; then
  tier="$(./scripts/risk-tier.sh "$log_dir/risk-tiers" <<<"$changed" 2>/dev/null | tail -n 1)" || tier=""
fi
case "$tier" in
  "tier: high") printf 'INFO  risk tier: high (security-reviewer required)\n' ;;
  "tier: "*)    printf 'INFO  risk tier: %s\n' "${tier#tier: }" ;;
  *)            printf 'INFO  risk tier: unknown (scripts/risk-tier.sh failed)\n' ;;
esac

if [ "$failed" -eq 0 ]; then
  printf 'verify-pr: all passed\n'
else
  printf 'verify-pr: %s failed\n' "$failed"
  exit 1
fi
