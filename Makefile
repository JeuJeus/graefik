# The browser files Go embeds are generated from package-lock.json, not committed.
.PHONY: ui build test

ui: ## install browser deps (install scripts disabled), vendor them, compile TypeScript
	npm ci
	npm run vendor
	npm run build

build: ui
	go build -o bin/traefik-routing-graph ./cmd/traefik-routing-graph

test: ui
	go test -race ./...
	npm run lint
	npm test
