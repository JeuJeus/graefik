# The browser files Go embeds are generated from package-lock.json, not committed.
.PHONY: ui build test demo screenshots

ui: ## install the npm tooling (install scripts disabled), compile TypeScript
	npm ci
	npm run ui

build: ui
	go build -o bin/graefik ./cmd/graefik

test: ui
	go test -race ./...
	npm run lint
	npm test

demo: ui ## run against a real Traefik (Docker) at http://127.0.0.1:9000
	scripts/demo.sh

screenshots: ui ## retake the README, website and markings screenshots (res/img/screenshots/; Docker, cwebp, ffmpeg)
	scripts/screenshots.sh
