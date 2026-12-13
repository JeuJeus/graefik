#!/usr/bin/env bash
# Runs the app against a real Traefik loaded with e2e/dynamic.yaml.
# Open http://127.0.0.1:9000 — Ctrl+C stops the app and Traefik.
set -euo pipefail
cd "$(dirname "$0")/.."

compose=(docker compose -p trg-demo -f e2e/compose.yaml)
cleanup() { "${compose[@]}" down --remove-orphans >/dev/null 2>&1 || true; }
trap cleanup EXIT

"${compose[@]}" up -d --quiet-pull
traefik_url="http://$("${compose[@]}" port traefik 8080)"

echo "Traefik API: $traefik_url"
echo "UI:          http://127.0.0.1:9000  (Ctrl+C to stop)"
# web (:80) and open (:666) are the entrypoints the demo declares reachable from the internet.
GRAEFIK_TRAEFIK_API_URL="$traefik_url" GRAEFIK_LISTEN_ADDR=127.0.0.1:9000 \
  GRAEFIK_PUBLIC_ENTRYPOINTS=web,open go run ./cmd/graefik
