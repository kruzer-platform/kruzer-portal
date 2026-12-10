#!/usr/bin/env bash
# Checks that a deploy bump between two commits only changes the image tag (newTag) of the
# local overlay, to a commit SHA (kruzer-platform ADR 0018). The CI runs it before opening
# the bump PR, and again on every run of a bump PR: anything else in that PR would merge
# with only the bump's approval.
# Usage: scripts/check-bump.sh <base> <head>
set -euo pipefail
base=${1:?usage: check-bump.sh <base> <head>}
head=${2:?usage: check-bump.sh <base> <head>}
file=deploy/overlays/local/kustomization.yaml
fail() { echo "check-bump: $*" >&2; exit 1; }

files="$(git diff --name-only "$base" "$head")"
[ "$files" = "$file" ] || fail "the bump must change only $file; it changes: ${files:-nothing}"

before="$(git show "$base:$file")"
after="$(git show "$head:$file")"
# Exactly one newTag, set to a full commit SHA.
tags="$(grep -cE '^[[:space:]]*newTag:' <<<"$after" || true)"
[ "$tags" = 1 ] || fail "$file must have exactly one newTag line (it has $tags)"
grep -qE '^[[:space:]]*newTag:[[:space:]]*[0-9a-f]{40}[[:space:]]*$' <<<"$after" \
  || fail "newTag must be a 40-character commit SHA"
# With the newTag values blanked, both versions must be identical (same line, same place).
blank() { sed -E 's/^([[:space:]]*newTag:).*/\1 <tag>/'; }
if ! diff <(blank <<<"$before") <(blank <<<"$after") >&2; then
  fail "only the newTag value may change in $file"
fi
echo "check-bump: only newTag changed"
