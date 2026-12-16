# kruzer-portal entry point. The app itself is driven by yarn (see README).
.DEFAULT_GOAL := help
.PHONY: help hooks scan risk-check verify-pr

help: ## Show available targets
	@grep -E '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | awk -F ':.*## ' '{printf "  %-11s %s\n", $$1, $$2}'

hooks: ## Enable the git hooks (gitleaks on commit, no direct push to main)
	@git config core.hooksPath .githooks
	@echo "hooks enabled: .githooks/pre-commit (gitleaks), .githooks/pre-push (no push to main)"

scan: ## Scan the whole Git history and the working tree for secrets (gitleaks)
	@gitleaks git --redact --no-banner --config .gitleaks.toml --exit-code 1 .
	@gitleaks dir --redact --no-banner --config .gitleaks.toml --exit-code 1 .

risk-check: ## Self-test of the risk tiers (.github/risk-tiers, ADR 0017): fixed cases and full coverage
	@./scripts/risk-check.sh

verify-pr: ## Every check before a PR, one line each (OK|SKIP|FAIL); the verifier runs it
	@./scripts/verify-pr.sh
