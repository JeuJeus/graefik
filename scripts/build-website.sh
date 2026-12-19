#!/bin/sh
# Assembles the project website into the given directory: the pages from
# website/ plus the images they share with the README and the UI, so git holds
# each image once, and the live demo: the UI (npm run build first), the Wasm
# module and the demo page made from the UI's own index.html. Used by the
# pages workflow and the website's browser tests.
set -eu

out="${1:?usage: scripts/build-website.sh <output directory>}"
root="$(dirname "$0")/.."

rm -rf "$out"
mkdir -p "$out/img"
cp "$root"/website/*.html "$root"/website/*.css "$root"/website/*.txt "$root"/website/*.xml "$out/"
cp "$root"/res/img/screenshots/*.webp "$out/img/"
cp "$root"/internal/web/ui/favicon.svg "$root"/res/img/og-preview.png "$out/"

mkdir -p "$out/ui" "$out/demo"
cp -r "$root"/internal/web/ui/dist "$root"/internal/web/ui/icons "$root"/internal/web/ui/style.css "$out/ui/"
cp "$root"/internal/web/ui/favicon.svg "$out/ui/"
cp "$root"/website/demo/sample.json "$out/demo/"
cp "$root"/website/demo.css "$root"/website/demo.js "$out/"
"$root"/scripts/build-wasm.sh "$out/wasm"
node "$root"/scripts/build-demo-page.mjs "$root"/internal/web/ui/index.html "$root"/website/demo/bar.html "$out/demo.html"
