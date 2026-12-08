# Generated browser dependencies

Everything in this folder except this README and `cytoscape.esm.min.d.mts`
is generated — not committed. `make ui` (`npm ci && npm run ui`) copies the files from the packages pinned in
`package-lock.json`; Go embeds them into the binary. CI and the Docker build
run the same step.

`cytoscape.esm.min.d.mts` is hand-written and committed: it gives TypeScript
the types of the copied module by re-exporting those of the `cytoscape` package.
