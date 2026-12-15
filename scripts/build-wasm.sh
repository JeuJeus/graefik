#!/bin/sh
# Builds the browser module and the JavaScript runtime that loads it into <output dir>.
# wasm_exec.js comes from the Go toolchain that builds the module and has to
# match its version, so it is copied, never committed.
set -eu
out="${1:?usage: scripts/build-wasm.sh <output dir>}"
root="$(cd "$(dirname "$0")/.." && pwd)"

mkdir -p "$out"
GOOS=js GOARCH=wasm go build -C "$root" -trimpath -ldflags="-s -w" -o "$(cd "$out" && pwd)/graefik.wasm" ./cmd/wasm
cp -f "$(go env GOROOT)/lib/wasm/wasm_exec.js" "$out/"
