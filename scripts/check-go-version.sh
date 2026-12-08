#!/usr/bin/env bash
# Fails when the Dockerfile builds with another Go than go.mod's toolchain:
# CI tests, lints and scans with go.mod's, so the shipped binary must use it too.
set -euo pipefail
cd "$(dirname "$0")/.."

toolchain=$(go mod edit -json | jq -r '.Toolchain // empty')
image_tag=$(sed -nE 's/^FROM .*golang:([0-9][0-9.]*)-.*/\1/p' Dockerfile)

if [[ -z "$toolchain" || -z "$image_tag" ]]; then
  echo "cannot read Go versions (go.mod toolchain: '$toolchain', Dockerfile golang tag: '$image_tag')" >&2
  exit 1
fi
if [[ "$toolchain" != "go$image_tag" ]]; then
  echo "Go version drift: go.mod toolchain $toolchain, Dockerfile golang:$image_tag" >&2
  exit 1
fi
echo "Go version consistent: $toolchain"
