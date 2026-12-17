#!/bin/sh
# Turns the output of `go tool cover -func` (stdin) into the JSON that a
# shields.io endpoint badge reads: the statement-weighted total of all packages.
set -eu

total="$(awk '$1 == "total:" { print $NF }')"
colour="$(printf '%s\n' "$total" | awk '{
  percent = $1 + 0
  print (percent >= 90 ? "brightgreen" : percent >= 80 ? "green" : percent >= 70 ? "yellowgreen" : percent >= 60 ? "yellow" : "red")
}')"
printf '{"schemaVersion":1,"label":"coverage GO","message":"%s","color":"%s"}\n' "$total" "$colour"
