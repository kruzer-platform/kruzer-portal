#!/usr/bin/env bash
# Template test, second half (kruzer-platform plan §9, T18): runs a rendered Go service's
# own checks. The first half (packages/template-tests) renders the template with the
# real fetch:template action; this script checks what it produced:
#   1. make verify (format, vet, golangci-lint, tests with the race detector)
#   2. the image for linux/amd64 and linux/arm64 (not pushed)
#   3. every overlay renders and its manifests validate (kustomize + kubeconform)
#   4. gitleaks finds nothing in the generated tree
#   5. merge rules (kruzer-platform ADR 0018): the CI never pushes to main, CODEOWNERS
#      names the approver, and scripts/check-bump.sh accepts only a newTag bump
#      (the same commit in both dev overlays, local and staging)
# Needs go, make, docker (buildx), kubectl, kubeconform and gitleaks.
# Usage: check-rendered-service.sh <rendered dir>
set -euo pipefail

DIR=${1:?usage: $0 <rendered service dir>}
cd "$DIR"
step() { printf '\n==> %s (%s)\n' "$1" "$(basename "$DIR")"; }

step "make verify"
make verify

step "image: linux/amd64 + linux/arm64"
docker buildx inspect kruzer-template-test >/dev/null 2>&1 \
  || docker buildx create --name kruzer-template-test --driver docker-container >/dev/null
docker buildx build --builder kruzer-template-test --platform linux/amd64,linux/arm64 .

for env in local staging; do
  step "manifests: kustomize build deploy/overlays/$env | kubeconform"
  kubectl kustomize "deploy/overlays/$env" | kubeconform -strict -summary -kubernetes-version 1.36.0 \
    -schema-location default \
    -schema-location 'https://raw.githubusercontent.com/datreeio/CRDs-catalog/main/{{.Group}}/{{.ResourceKind}}_{{.ResourceAPIVersion}}.json' -
done

step "gitleaks over the generated tree"
gitleaks dir --redact --no-banner --config .gitleaks.toml --exit-code 1 .

step "merge rules: no push to main, CODEOWNERS, check-bump.sh"
ci=.github/workflows/ci.yml
if grep -nE 'push origin (HEAD:)?main|git push[^#]*[[:space:]]main([[:space:]]|$)' "$ci"; then
  echo "the CI must never push to main (ADR 0018)"; exit 1
fi
grep -nE '^\* @[A-Za-z0-9-]+$' .github/CODEOWNERS >/dev/null || { echo "CODEOWNERS must name the approver for every path"; exit 1; }
# check-bump.sh on a throwaway copy of the overlays: one good bump, and bad ones that must
# each be refused for their own reason.
work="$(mktemp -d "${TMPDIR:-/tmp}/bump.XXXXXX")"
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/deploy"
cp -R deploy/overlays "$work/deploy/"
(
  cd "$work"
  git init -q && git add -A && git -c user.email=t@t -c user.name=t commit -qm base
  base="$(git rev-parse HEAD)"
  sha="$(printf '%040d' 1 | tr 0 a)"
  other="$(printf '%040d' 2 | tr 0 b)"
  l=deploy/overlays/local/kustomization.yaml
  s=deploy/overlays/staging/kustomization.yaml
  tag() { printf 's/^([[:space:]]*newTag:).*/\\1 %s/' "$1"; }
  edit() { sed -i.bak -E "$2" "$1" && rm -f "$1.bak"; }   # edit <file> <sed expression>
  # bump <name> <text its output must have> <ok|fail>: commits the edits made since the last
  # case, checks them and goes back to the base.
  bump() {
    local got=ok out
    git add -A && git -c user.email=t@t -c user.name=t commit -qm "$1"
    out="$("$OLDPWD/scripts/check-bump.sh" "$base" HEAD 2>&1)" || got=fail
    [ "$got" = "$3" ] && grep -qF -- "$2" <<<"$out" \
      || { echo "check-bump.sh: $1 → $got, expected $3 with \"$2\"; it said: $out"; exit 1; }
    echo "  check-bump.sh: $1 → $got ($(tail -n 1 <<<"$out"))"
    git reset -q --hard "$base"
  }
  both() { edit "$l" "$(tag "$1")"; edit "$s" "$(tag "$1")"; }

  both "$sha";                                          bump good-bump "only newTag changed" ok
  both "$sha"; echo x > evil.sh;                        bump extra-file "must change exactly" fail
  edit "$l" "$(tag "$sha")";                            bump only-local "must change exactly" fail
  edit "$s" "$(tag "$sha")";                            bump only-staging "must change exactly" fail
  edit "$l" "$(tag "$sha")"; edit "$s" "$(tag "$other")"; bump tags-differ "the same newTag" fail
  both latest;                                          bump not-a-sha "40-character commit SHA" fail
  both "$sha"; chmod +x "$s";                           bump mode-changed "file mode must not change" fail
  for f in "$l" "$s"; do   # each file is checked, not only the first
    both "$sha"; edit "$f" 's#\.\./\.\./base#../../evil#'; bump "extra-line in $f" "only the newTag value may change in $f" fail
    both "$sha"; edit "$f" '/^[[:space:]]*newTag:/d';      bump "tag-removed in $f" "$f must have exactly one newTag" fail
  done
)

printf '\n%s: OK\n' "$(basename "$DIR")"
