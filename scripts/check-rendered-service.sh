#!/usr/bin/env bash
# Template test, second half (kruzer-platform plan §9, T18): runs a rendered Go service's
# own checks. The first half (packages/template-tests) renders the template with the
# real fetch:template action; this script checks what it produced:
#   1. make verify (format, vet, golangci-lint, tests with the race detector)
#   2. the image for linux/amd64 and linux/arm64 (not pushed)
#   3. the local overlay renders and its manifests validate (kustomize + kubeconform)
#   4. gitleaks finds nothing in the generated tree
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

printf '\n%s: OK\n' "$(basename "$DIR")"
