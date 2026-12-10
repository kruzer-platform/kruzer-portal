#!/usr/bin/env bash
# Checks that a deploy bump between two commits only changes the image tag (newTag) of the
# local overlay (kruzer-platform ADR 0018). The CI runs it before opening the bump PR and
# posting its status: anything else in that PR would merge with only the bump's approval.
# Usage: scripts/check-bump.sh <base> <head>
set -euo pipefail
base=${1:?usage: check-bump.sh <base> <head>}
head=${2:?usage: check-bump.sh <base> <head>}
file=deploy/overlays/local/kustomization.yaml

files="$(git diff --name-only "$base" "$head")"
if [ "$files" != "$file" ]; then
  echo "check-bump: the bump must change only $file; it changes:" >&2
  echo "$files" >&2
  exit 1
fi
# Every removed line must be a newTag line (the first bump replaces "initial"), and every
# added line a newTag set to a commit SHA. The +++/--- headers are not changes.
changed="$(git diff -U0 "$base" "$head" -- "$file" | grep -E '^[-+]' | grep -vE '^(\+\+\+|---)' || true)"
others="$(grep -vE '^-[[:space:]]*newTag:[[:space:]]*[^[:space:]]+[[:space:]]*$|^\+[[:space:]]*newTag:[[:space:]]*[0-9a-f]{40}[[:space:]]*$' <<<"$changed" || true)"
if [ -z "$changed" ] || [ -n "$others" ]; then
  echo "check-bump: only the newTag line may change in $file:" >&2
  echo "${others:-(no change)}" >&2
  exit 1
fi
echo "check-bump: only newTag changed"
