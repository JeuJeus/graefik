#!/bin/sh
# Runs the tests of the packages the browser build contains under WebAssembly,
# in Node (which CI has for the UI tests). The runner gets a minimal
# environment: Go's Wasm runtime refuses a large one ("total length of command
# line and environment variables exceeds limit").
set -eu
cd "$(dirname "$0")/.."
runner="$(go env GOROOT)/lib/wasm/go_js_wasm_exec"
GOOS=js GOARCH=wasm go test -exec "env -i PATH=$PATH $runner" \
  ./cmd/wasm ./internal/browser ./internal/graph ./internal/response ./internal/rule ./internal/trace ./internal/traefik/wire
