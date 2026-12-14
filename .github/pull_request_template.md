Closes #<!-- issue number -->

## What changed
<!-- One to three sentences, as a user would notice it. -->

## How it was tested
- [ ] `go test -race ./...` and `golangci-lint run`
- [ ] `npm test` and `npm run lint`
- [ ] `go test -tags e2e ./e2e/...` (when routing, the Traefik API or the UI flow changed)

## Review pass
- [ ] `govulncheck ./...`
- [ ] Simplification, code and security review of the diff
- Rejected findings: <!-- one line each, or "none" -->

## Docs
<!-- Tick exactly one: the docs check fails otherwise. -->
- [ ] updated: README, website (including `llms.txt`), `docs/architecture.md`, `docs/threat-model.md` as needed
- [ ] no claim in them changed
