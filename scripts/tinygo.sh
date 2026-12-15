#!/bin/sh
# Runs a command in the pinned TinyGo image (scripts/tinygo/Dockerfile) with the
# repository read-only at /src and <output dir> writable at /out. Needs Docker
# only. Go modules and build results are cached between runs.
set -eu
out="${1:?usage: scripts/tinygo.sh <output dir> <command> [args]}"
shift
root="$(cd "$(dirname "$0")/.." && pwd)"
cache="${XDG_CACHE_HOME:-$HOME/.cache}/graefik-tinygo"
mkdir -p "$out" "$cache"

image="$(docker build -q "$root/scripts/tinygo")"
# GOTOOLCHAIN=local: build with the image's Go, never a downloaded one.
docker run --rm -u "$(id -u):$(id -g)" -w /src \
  -v "$root:/src:ro" -v "$(cd "$out" && pwd):/out" -v "$cache:/cache" \
  -e HOME=/tmp -e XDG_CACHE_HOME=/cache -e GOCACHE=/cache/go-build -e GOMODCACHE=/cache/mod \
  -e GOTOOLCHAIN=local -e GOFLAGS=-buildvcs=false \
  "$image" "$@"
