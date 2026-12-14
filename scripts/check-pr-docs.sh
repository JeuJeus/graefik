#!/usr/bin/env bash
# Fails unless the pull request description ticks exactly one Docs option.
# The description arrives only in PR_BODY, never interpolated into a script.
set -euo pipefail

count_ticked() {
  printf '%s\n' "${PR_BODY:-}" | tr -d '\r' | grep -cE "^- \[[xX]\] $1" || true
}

ticked=$(( $(count_ticked 'updated:') + $(count_ticked 'no claim in them changed') ))

if (( ticked == 0 )); then
  echo "Docs: tick one of the two options in the pull request description" >&2
  exit 1
fi
if (( ticked > 1 )); then
  echo "Docs: the two options exclude each other, tick only one" >&2
  exit 1
fi
