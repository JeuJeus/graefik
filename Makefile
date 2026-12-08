# The browser files Go embeds are generated from package-lock.json, not committed.
.PHONY: ui build test

ui: ## install browser deps (install scripts disabled) and generate embedded files
	npm ci
	npm run vendor

build: ui
	go build -o bin/traefik-routing-graph ./cmd/traefik-routing-graph

test: ui
	go test -race ./...
	npm test
