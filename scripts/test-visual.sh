#!/bin/sh
# Compares screenshots of the UI with e2e/visual/baselines, or with "update"
# redraws the baselines that differ. Runs in the pinned Playwright image
# (scripts/playwright/Dockerfile) without network, the repository read-only.
# Needs Docker, node_modules and the built UI (npm run test:visual builds it).
# What differed is in test-results/visual/run.
set -eu
root="$(cd "$(dirname "$0")/.." && pwd)"
baselines="$root/e2e/visual/baselines"
results="$root/test-results/visual"
mkdir -p "$baselines" "$results"

case "${1:-}" in
  "") baselines_access=ro; update=none; specs="" ;;
  update) baselines_access=rw; update=changed; specs=views.spec.ts ;;
  *) echo "usage: scripts/test-visual.sh [update]" >&2; exit 2 ;;
esac

image="$(docker build -q "$root/scripts/playwright")"
docker run --rm --init --network none --cap-drop ALL --security-opt no-new-privileges --shm-size 1g \
  -u "$(id -u):$(id -g)" -w /src -e HOME=/tmp \
  -v "$root:/src:ro" -v "$baselines:/src/e2e/visual/baselines:$baselines_access" -v "$results:/src/test-results/visual" \
  "$image" npx playwright test -c playwright.visual.config.ts --output test-results/visual/run --update-snapshots="$update" $specs
