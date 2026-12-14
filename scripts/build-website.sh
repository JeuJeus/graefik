#!/bin/sh
# Assembles the project website into the given directory: the pages from
# website/ plus the images they share with the README and the UI, so git holds
# each image once. Used by the pages workflow and the website's browser tests.
set -eu

out="${1:?usage: scripts/build-website.sh <output directory>}"
root="$(dirname "$0")/.."

rm -rf "$out"
mkdir -p "$out/img"
cp "$root"/website/*.html "$root"/website/*.css "$root"/website/*.txt "$root"/website/*.xml "$out/"
cp "$root"/res/img/screenshots/*.png "$out/img/"
cp "$root"/internal/web/ui/favicon.svg "$root"/res/img/social-preview.png "$out/"
