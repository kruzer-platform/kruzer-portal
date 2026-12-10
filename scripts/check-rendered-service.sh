#!/usr/bin/env bash
# Template test, second half (kruzer-platform plan §9, T18): runs a rendered Go service's
# own checks. The first half (packages/template-tests) renders the template with the
# real fetch:template action; this script checks what it produced:
#   1. make verify (format, vet, golangci-lint, tests with the race detector)
#   2. the image for linux/amd64 and linux/arm64 (not pushed)
#   3. the local overlay renders and its manifests validate (kustomize + kubeconform)
#   4. gitleaks finds nothing in the generated tree
#   5. merge rules (kruzer-platform ADR 0018): the CI never pushes to main, CODEOWNERS
#      names the approver, and scripts/check-bump.sh accepts only a newTag bump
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

step "manifests: kustomize build deploy/overlays/local | kubeconform"
kubectl kustomize deploy/overlays/local | kubeconform -strict -summary -kubernetes-version 1.36.0 \
  -schema-location default \
  -schema-location 'https://raw.githubusercontent.com/datreeio/CRDs-catalog/main/{{.Group}}/{{.ResourceKind}}_{{.ResourceAPIVersion}}.json' -

step "gitleaks over the generated tree"
gitleaks dir --redact --no-banner --config .gitleaks.toml --exit-code 1 .

step "merge rules: no push to main, CODEOWNERS, check-bump.sh"
ci=.github/workflows/ci.yml
if grep -nE 'push origin (HEAD:)?main|git push[^#]*[[:space:]]main([[:space:]]|$)' "$ci"; then
  echo "the CI must never push to main (ADR 0018)"; exit 1
fi
grep -nE '^\* @[A-Za-z0-9-]+$' .github/CODEOWNERS >/dev/null || { echo "CODEOWNERS must name the approver for every path"; exit 1; }
# check-bump.sh on a throwaway copy of the overlay: one good bump, four bad ones.
work="$(mktemp -d "${TMPDIR:-/tmp}/bump.XXXXXX")"
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/deploy/overlays/local"
cp deploy/overlays/local/kustomization.yaml "$work/deploy/overlays/local/"
(
  cd "$work"
  git init -q && git add -A && git -c user.email=t@t -c user.name=t commit -qm base
  base="$(git rev-parse HEAD)"
  sha="$(printf '%040d' 1 | tr 0 a)"
  bump() {   # bump <name> <expect: ok|fail> <sed expression> [extra file]
    git checkout -q "$base" && git checkout -q -B "$1"
    sed -i.bak -E "$3" deploy/overlays/local/kustomization.yaml && rm -f deploy/overlays/local/kustomization.yaml.bak
    [ -z "${4:-}" ] || echo x > "$4"
    git add -A && git -c user.email=t@t -c user.name=t commit -qm "$1"
    if "$OLDPWD/scripts/check-bump.sh" "$base" HEAD >/dev/null 2>&1; then got=ok; else got=fail; fi
    [ "$got" = "$2" ] || { echo "check-bump.sh: $1 → $got, expected $2"; exit 1; }
    echo "  check-bump.sh: $1 → $got"
  }
  bump good-bump ok "s/^([[:space:]]*newTag:).*/\\1 $sha/"
  bump extra-line fail "s/^([[:space:]]*newTag:).*/\\1 $sha/; s#\\.\\./\\.\\./base#../../evil#"
  bump extra-file fail "s/^([[:space:]]*newTag:).*/\\1 $sha/" evil.sh
  bump not-a-sha fail "s/^([[:space:]]*newTag:).*/\\1 latest/"
  bump tag-removed fail "/^[[:space:]]*newTag:/d"
)

printf '\n%s: OK\n' "$(basename "$DIR")"
