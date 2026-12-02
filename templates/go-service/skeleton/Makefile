# ${{ values.name }}: every check an agent or a person runs before a PR. CI runs the same.
GOLANGCI_LINT_VERSION := v2.15.0
GOLANGCI_LINT := go run github.com/golangci/golangci-lint/v2/cmd/golangci-lint@$(GOLANGCI_LINT_VERSION)
IMAGE ?= ${{ values.name }}:dev

.DEFAULT_GOAL := help
.PHONY: help verify fmt-check vet lint test build run image

help: ## Show the available targets
	@grep -E '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | awk -F ':.*## ' '{printf "  %-10s %s\n", $$1, $$2}'

verify: fmt-check vet lint test ## The single verification command: format, vet, lint and tests

fmt-check: ## Fail if any file is not gofmt-formatted
	@out="$$(gofmt -l .)"; if [ -n "$$out" ]; then echo "not formatted (run: gofmt -w .):"; echo "$$out"; exit 1; fi

vet: ## go vet
	go vet ./...

lint: ## golangci-lint (pinned version, checked by Go's checksum database)
	$(GOLANGCI_LINT) run ./...

test: ## Tests with the race detector
	go test -race ./...

build: ## Build the binary into bin/server
	CGO_ENABLED=0 go build -trimpath -o bin/server ./cmd/server

run: ## Run locally on :8080
	go run ./cmd/server

image: ## Build the container image
	docker build -t $(IMAGE) .
