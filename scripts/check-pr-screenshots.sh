#!/usr/bin/env bash
# Fails when a pull request changes what the README's and the website's
# screenshots show (the UI, the demo routing, the list of shots) without
# retaking them afterwards. Reads only git history; the pull request
# description arrives only in PR_BODY and is matched, never evaluated.
set -euo pipefail

shown_by=(internal/web/ui e2e/dynamic.yaml e2e/compose.yaml scripts/screenshots scripts/screenshots.sh playwright.screenshots.config.ts)
images=res/img/screenshots

start="$(git merge-base "${BASE_SHA:?}" "${HEAD_SHA:?}")"
last_change() { git log -1 --format=%H "$start..$HEAD_SHA" -- "$@"; }

last_ui_change="$(last_change "${shown_by[@]}")"
[[ -n "$last_ui_change" ]] || exit 0

if printf '%s\n' "${PR_BODY:-}" | tr -d '\r' | grep -qE '^- \[[xX]\] no visual change'; then
  exit 0
fi

last_image_change="$(last_change "$images")"
if [[ -n "$last_image_change" ]] && git merge-base --is-ancestor "$last_ui_change" "$last_image_change"; then
  exit 0
fi

echo "Screenshots: this pull request changes what they show. Run make screenshots and commit res/img/screenshots/ after the last such change, or tick \"no visual change\" in the description." >&2
exit 1
