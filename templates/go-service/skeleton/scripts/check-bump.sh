#!/usr/bin/env bash
# Checks that a deploy bump between two commits changes exactly the dev overlays (local and
# staging, both of them), each only in its image tag (newTag), to the same commit SHA
# (kruzer-platform ADR 0018, ADR 0022). The CI runs it before opening the bump PR, and again
# on every run of a bump PR: anything else in that PR would merge with only the bump's
# approval.
# Usage: scripts/check-bump.sh <base> <head>
set -euo pipefail
base=${1:?usage: check-bump.sh <base> <head>}
head=${2:?usage: check-bump.sh <base> <head>}
# In git's order (sorted by path).
overlays=(deploy/overlays/local/kustomization.yaml deploy/overlays/staging/kustomization.yaml)
fail() { echo "check-bump: $*" >&2; exit 1; }

files="$(git diff --name-only "$base" "$head")"
[ "$files" = "$(printf '%s\n' "${overlays[@]}")" ] \
  || fail "the bump must change exactly ${overlays[*]}; it changes: ${files:-nothing}"
# Still regular files: the text of a symlink or an executable could look like a good bump.
modes="$(git diff --raw "$base" "$head" | cut -d' ' -f1,2 | sort -u)"
[ "$modes" = ":100644 100644" ] || fail "the overlays' file mode must not change (it is $modes)"

# With the newTag values blanked, both versions must be identical (same line, same place).
blank() { sed -E 's/^([[:space:]]*newTag:).*/\1 <tag>/'; }
bumped=""
for file in "${overlays[@]}"; do
  before="$(git show "$base:$file")"
  after="$(git show "$head:$file")"
  # Exactly one newTag, set to a full commit SHA.
  tags="$(grep -cE '^[[:space:]]*newTag:' <<<"$after" || true)"
  [ "$tags" = 1 ] || fail "$file must have exactly one newTag line (it has $tags)"
  tag="$(sed -nE 's/^[[:space:]]*newTag:[[:space:]]*([0-9a-f]{40})[[:space:]]*$/\1/p' <<<"$after")"
  [ -n "$tag" ] || fail "newTag must be a 40-character commit SHA in $file"
  if ! diff <(blank <<<"$before") <(blank <<<"$after") >&2; then
    fail "only the newTag value may change in $file"
  fi
  # The same image in every dev overlay.
  [ "${bumped:-$tag}" = "$tag" ] || fail "every overlay must get the same newTag: $file has $tag, not $bumped"
  bumped="$tag"
done
echo "check-bump: only newTag changed, to $bumped in every dev overlay"
