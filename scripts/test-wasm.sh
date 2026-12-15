#!/bin/sh
# Runs the tests of the packages the browser build contains under TinyGo's
# WebAssembly, with the stack size of the build (scripts/build-wasm.sh). A
# module that crashes leaves Node waiting instead of failing, so the run has a
# time limit.
set -eu
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
"$(dirname "$0")"/tinygo.sh "$out" timeout 600 tinygo test -target wasm -stack-size=256KB \
  ./cmd/wasm ./internal/browser ./internal/graph ./internal/response ./internal/rule ./internal/trace ./internal/traefik/wire
