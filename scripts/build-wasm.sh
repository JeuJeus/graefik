#!/bin/sh
# Builds the browser module with TinyGo, about a third of standard Go's size,
# and the JavaScript runtime that loads it into <output dir>. wasm_exec.js has
# to come from the same TinyGo, so it is copied, never committed. TinyGo's
# stacks do not grow: 256 KB holds the deepest rule the parser accepts.
set -eu
out="${1:?usage: scripts/build-wasm.sh <output dir>}"
"$(dirname "$0")"/tinygo.sh "$out" sh -c '
  tinygo build -target wasm -no-debug -stack-size=256KB -o /out/graefik.wasm ./cmd/wasm &&
  cp -f "$(tinygo env TINYGOROOT)/targets/wasm_exec.js" /out/'
