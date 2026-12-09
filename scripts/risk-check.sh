#!/usr/bin/env bash
# Self-test of .github/risk-tiers (ADR 0017 in kruzer-platform): fixed cases keep their
# tier, and every tracked file is covered by a rule. Run by `make risk-check` and by CI
# (job "Risk tier rules") on the pull request's own version of the rules.
set -euo pipefail
cd "$(dirname "$0")/.."
rules=.github/risk-tiers
failed=0
while read -r want path; do
  got="$(echo "$path" | scripts/risk-tier.sh "$rules" | awk 'NR == 1 {print $1}')"
  [ "$got" = "$want" ] || { echo "✘ risk tier of $path: $got (expected $want)"; failed=1; }
done <<'CASES'
low docs/templates/go-service.md
low README.md
low plugins/kruzer-backend/src/actions/findService.test.ts
low packages/template-tests/src/goService.test.ts
medium packages/app/src/modules/home/homeModule.tsx
medium plugins/kruzer-backend/src/actions/findService.ts
medium templates/go-service/skeleton/README.md
medium templates/go-service/skeleton/cmd/server/main.go
medium scripts/check-rendered-service.sh
medium templates/go-service/skeleton/internal/${{ "mcpserver" if values.withMcp }}/mcpserver.go
high app-config.production.yaml
high app-config.yaml
high catalog/org.yaml
high templates/go-service/skeleton/go.mod
high .nvmrc
high packages/backend/src/index.ts
high plugins/kruzer-backend/src/actions/createService.ts
high templates/go-service/template.yaml
high templates/go-service/skeleton/.github/workflows/ci.yml
high packages/template-tests/package.json
high yarn.lock
high Dockerfile
high .github/risk-tiers
high CLAUDE.md
high a-new-folder/anything.ts
CASES
# -z: git would quote unusual names (the template's ${{ ... }} paths); the matched rule is
# the last field, since a path may contain spaces.
unlisted="$(git ls-files -z | tr '\0' '\n' | scripts/risk-tier.sh "$rules" | awk '$NF == "(unlisted)"' | sed -E 's/^high (.*) \(unlisted\)$/\1/')"
[ -z "$unlisted" ] || { echo "✘ tracked files no rule covers (they would be high): $(tr '\n' ' ' <<<"$unlisted")"; failed=1; }
if ((failed)); then echo "risk-check FAILED"; exit 1; fi
echo "risk-check OK: fixed cases hold, every tracked file is covered by a rule"
