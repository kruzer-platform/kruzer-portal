#!/usr/bin/env bash
# CI helper: builds the portal image for ONE platform on a native runner.
#   PUSH=true  → pushes it by digest (no tag) and writes the digest to $GITHUB_OUTPUT;
#   otherwise  → only builds it (pull requests).
# The multi-arch tag is created afterwards from both digests (see .github/workflows/ci.yml).
# Usage: ci-build-image.sh <platform> <image>   e.g. linux/arm64 ghcr.io/<org>/kruzer-portal
set -euo pipefail

PLATFORM=$1
IMAGE=$2
SOURCE="${GITHUB_SERVER_URL:-https://github.com}/${GITHUB_REPOSITORY:-kruzer-platform/kruzer-portal}"

docker buildx create --use --name kruzer >/dev/null

args=(--platform "$PLATFORM"
      --label "org.opencontainers.image.source=$SOURCE"
      --label "org.opencontainers.image.revision=${GITHUB_SHA:-dev}")

if [ "${PUSH:-false}" = true ]; then
  docker buildx build "${args[@]}" \
    --output "type=image,name=$IMAGE,push-by-digest=true,name-canonical=true,push=true" \
    --metadata-file /tmp/build-metadata.json .
  digest="$(jq -r '."containerimage.digest"' /tmp/build-metadata.json)"
  [[ "$digest" == sha256:* ]] || { echo "no digest in the build metadata" >&2; exit 1; }
  echo "digest=$digest" >> "$GITHUB_OUTPUT"
  echo "pushed $IMAGE@$digest ($PLATFORM)"
else
  docker buildx build "${args[@]}" .
  echo "built $PLATFORM (not pushed)"
fi
