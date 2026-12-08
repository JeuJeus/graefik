# Generated browser dependencies

Everything else in this folder is generated — not committed. `make ui`
(`npm ci && npm run vendor`) copies the files from the packages pinned in
`package-lock.json`; Go embeds them into the binary. CI and the Docker build
run the same step.
