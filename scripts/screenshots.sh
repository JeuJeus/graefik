#!/usr/bin/env bash
# Takes the screenshots of the README and the website (res/img/screenshots/)
# and the crops of docs/markings.md (res/img/screenshots/markings/) against the
# demo routing of e2e/dynamic.yaml in a real Traefik (Docker), as PNG, makes the
# WebP versions the website loads from them (cwebp) and the usage GIF of the
# README (ffmpeg).
set -euo pipefail
cd "$(dirname "$0")/.."

output_directory="$PWD/res/img/screenshots"
app_address=127.0.0.1:9100
compose=(docker compose -p trg-screenshots -f e2e/compose.yaml)
work_directory="$(mktemp -d)"
app_pid=""
cleanup() {
  [[ -z "$app_pid" ]] || kill "$app_pid" 2>/dev/null || true
  "${compose[@]}" down --remove-orphans >/dev/null 2>&1 || true
  rm -rf "$work_directory"
}
trap cleanup EXIT

command -v cwebp >/dev/null || { echo "cwebp not found: install the webp package" >&2; exit 1; }
command -v ffmpeg >/dev/null || { echo "ffmpeg not found: install the ffmpeg package" >&2; exit 1; }

"${compose[@]}" up -d --quiet-pull
traefik_url="http://$("${compose[@]}" port traefik 8080)"

go build -o "$work_directory/graefik" ./cmd/graefik
GRAEFIK_TRAEFIK_API_URL="$traefik_url" GRAEFIK_LISTEN_ADDR="$app_address" \
  GRAEFIK_PUBLIC_ENTRYPOINTS=web,open "$work_directory/graefik" &
app_pid=$!
timeout 30 bash -c "until curl -fs http://$app_address/ >/dev/null; do sleep 0.2; done"

GRAEFIK_SCREENSHOT_APP_URL="http://$app_address" GRAEFIK_SCREENSHOT_DIR="$output_directory" \
  npx playwright test -c playwright.screenshots.config.ts take.spec.ts markings.spec.ts

for png in "$output_directory"/*.png; do
  cwebp -quiet -q 90 -m 6 "$png" -o "${png%.png}.webp"
done

# The usage GIF: one screenshot per step, shown for the time usage.ts says and
# faded into the next, so the same UI gives the same GIF. One palette for all
# frames keeps it small and stable.
frames_directory="$work_directory/usage-frames"
mkdir -p "$frames_directory"
GRAEFIK_SCREENSHOT_APP_URL="http://$app_address" GRAEFIK_USAGE_FRAMES_DIR="$frames_directory" \
  npx playwright test -c playwright.screenshots.config.ts usage.spec.ts
mapfile -t frame_inputs < "$frames_directory/usage-inputs.txt"
(cd "$frames_directory" && ffmpeg -v error -y "${frame_inputs[@]}" \
  -filter_complex "$(cat usage-filter.txt);[faded]fps=12,split[a][b];[a]palettegen=max_colors=96:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle" \
  -loop 0 "$output_directory/usage.gif")
