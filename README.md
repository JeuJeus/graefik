# traefik-routing-graph

[![ci](https://github.com/JeuJeus/traefik-routing-graph/actions/workflows/ci.yml/badge.svg)](https://github.com/JeuJeus/traefik-routing-graph/actions/workflows/ci.yml)
[![security](https://github.com/JeuJeus/traefik-routing-graph/actions/workflows/security.yml/badge.svg)](https://github.com/JeuJeus/traefik-routing-graph/actions/workflows/security.yml)

Shows how a running Traefik routes traffic — entrypoints → routers → services — as a graph, read live from the Traefik API.

## Technologies

- Go (standard library, [samber/lo](https://github.com/samber/lo))
- Traefik v3 API (read-only)
- GitHub Actions, golangci-lint (incl. gosec), govulncheck, gitleaks
- Docker as release format
- Docker Compose for end-to-end tests

## Approach

- Test-driven development: every behavior starts with a failing test
- Functional core, imperative shell: pure graph model, I/O only in adapters
- Security by default: local-only, strict limits, no secrets in URLs or logs
- Verified against a real Traefik in CI

## Features

- Reads all HTTP routers from the Traefik API (paginated, size- and time-limited)
- Builds the routing graph, including multi-layer routing (parent/child routers)
- Keeps disabled routers with Traefik's status and errors, to show broken routes
- Serves the graph as JSON at `GET /api/graph` with strict security headers

## Status

- [x] Graph model and Traefik API client
- [x] JSON API, configuration, graceful shutdown
- [x] End-to-end test against Traefik v3.8.1
- [ ] Web UI
- [ ] Protection against DNS rebinding (Host allowlist)
- [ ] Container image
