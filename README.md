# traefik-routing-graph

[![ci](https://github.com/JeuJeus/traefik-routing-graph/actions/workflows/ci.yml/badge.svg)](https://github.com/JeuJeus/traefik-routing-graph/actions/workflows/ci.yml)
[![security](https://github.com/JeuJeus/traefik-routing-graph/actions/workflows/security.yml/badge.svg)](https://github.com/JeuJeus/traefik-routing-graph/actions/workflows/security.yml)

Shows how a running Traefik routes traffic — entrypoints → routers → services — as a graph, read live from the Traefik API.

<!-- Screenshot: add once the web UI exists. -->

## Quick start

> The image is not published yet (see [Status](#status)); this is the intended usage.

Run it next to Traefik, in the same Docker network, with Traefik's API enabled (`--api`):

```yaml
services:
  traefik-routing-graph:
    image: ghcr.io/jeujeus/traefik-routing-graph:latest
    environment:
      TRG_TRAEFIK_API_URL: http://traefik:8080
    ports:
      - "127.0.0.1:9000:9000" # reachable from this machine only
```

Then open <http://127.0.0.1:9000/api/graph>.

## Configuration

| Variable              | Default         | Meaning                                                   |
|-----------------------|-----------------|-----------------------------------------------------------|
| `TRG_TRAEFIK_API_URL` | — (required)    | Traefik API base URL, `http(s)://`, no credentials        |
| `TRG_LISTEN_ADDR`     | `:9000` (image) | Address the tool listens on inside the container          |
| `TRG_TRAEFIK_TIMEOUT` | `5s`            | Timeout per request to the Traefik API                    |

¹ `localhost`, `127.0.0.1`, `::1` when listening on loopback only; otherwise required.
Requests for any other host get `421` — this blocks DNS-rebinding attacks from web pages.
| `TRG_ALLOWED_HOSTS`   | loopback names¹ | Comma-separated host names the tool may be reached by     |

## Security

The graph reveals your internal network layout. The tool has no login — publish
its port on localhost only, or put it on an internal network behind
authentication. The image will run as non-root on a read-only, minimal base.
Details: [threat model](docs/threat-model.md).

## Technologies

- Go (standard library, [samber/lo](https://github.com/samber/lo))
- TypeScript (functional, strict) and [Cytoscape.js](https://js.cytoscape.org/) in the browser, managed with hardened npm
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

## Development

Needs Go and Node (see `.nvmrc`). The browser files Go embeds are generated from
`package-lock.json` and the TypeScript sources, so run `make ui` after cloning and after UI changes.

```sh
make ui                              # npm ci, vendor browser deps, compile TypeScript
make demo                            # UI against a real Traefik (Docker): http://127.0.0.1:9000
npm run lint                         # UI lint (strict + functional rules)
npm test                             # UI type check + unit tests
TRG_TRAEFIK_API_URL=http://localhost:8080 TRG_LISTEN_ADDR=127.0.0.1:9000 \
  go run ./cmd/traefik-routing-graph   # run from source
go test -race ./...                  # unit tests
golangci-lint run                    # lint incl. gosec
govulncheck ./...                    # known vulnerabilities
go test -tags e2e ./e2e/...          # against a real Traefik (needs Docker)
```

Design decisions: [architecture](docs/architecture.md).

## Status

- [x] Graph model and Traefik API client
- [x] JSON API, configuration, graceful shutdown
- [x] End-to-end test against Traefik v3.8.1
- [ ] Web UI
- [x] Protection against DNS rebinding (Host allowlist)
- [ ] Docker image (distroless, non-root, read-only), published to GHCR
