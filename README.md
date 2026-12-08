# traefik-routing-graph

[![ci](https://github.com/JeuJeus/traefik-routing-graph/actions/workflows/ci.yml/badge.svg)](https://github.com/JeuJeus/traefik-routing-graph/actions/workflows/ci.yml)
[![security](https://github.com/JeuJeus/traefik-routing-graph/actions/workflows/security.yml/badge.svg)](https://github.com/JeuJeus/traefik-routing-graph/actions/workflows/security.yml)

Shows how a running Traefik routes traffic — entrypoints → routers → services — as a graph, read live from the Traefik API.

<!-- Screenshot: add once the web UI exists. -->

## Quick start

> Images are published from the first release (`v*` tag) on; until then, build it with `docker build -t traefik-routing-graph .`.

Run it next to Traefik, in the same Docker network, with Traefik's API enabled (`--api`):

```yaml
services:
  traefik-routing-graph:
    image: ghcr.io/jeujeus/traefik-routing-graph:latest
    environment:
      TRG_TRAEFIK_API_URL: http://traefik:8080
    ports:
      - "127.0.0.1:9000:9000" # reachable from this machine only
    read_only: true
    cap_drop: [ALL]
    security_opt:
      - no-new-privileges:true
```

Then open <http://127.0.0.1:9000/>. Reaching it by another name (e.g. a host name
behind a reverse proxy)? Add it to `TRG_ALLOWED_HOSTS`.

Images are built for amd64 and arm64 and carry an SBOM and a signed build
provenance attestation:

```sh
gh attestation verify oci://ghcr.io/jeujeus/traefik-routing-graph:<version> --owner jeujeus
```

## Configuration

| Variable              | Default         | Meaning                                                   |
|-----------------------|-----------------|-----------------------------------------------------------|
| `TRG_TRAEFIK_API_URL` | — (required)    | Traefik API base URL, `http(s)://`, no credentials        |
| `TRG_LISTEN_ADDR`     | `:9000` (image) | Address the tool listens on inside the container          |
| `TRG_TRAEFIK_TIMEOUT` | `5s`            | Timeout per request to the Traefik API                    |
| `TRG_ALLOWED_HOSTS`   | loopback names¹ | Comma-separated host names the tool may be reached by     |

¹ `localhost`, `127.0.0.1`, `::1` (set in the image; outside it, the default when
listening on loopback only, otherwise required). Requests for any other host get
`421` — this blocks DNS-rebinding attacks from web pages.

## Security

The graph reveals your internal network layout. The tool has no login — publish
its port on localhost only, or put it on an internal network behind
authentication. The image runs as non-root on a minimal distroless base and
works with a read-only filesystem and no capabilities.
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
- Web UI: draws the graph, lists broken routers with Traefik's errors, refreshes on demand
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
TRG_E2E_BROWSER=1 TRG_E2E_IMAGE=1 \
  go test -tags e2e ./e2e/...        # plus browser tests and the Docker image
```

Design decisions: [architecture](docs/architecture.md).

## Status

- [x] Graph model and Traefik API client
- [x] JSON API, configuration, graceful shutdown
- [x] End-to-end test against Traefik v3.8.1
- [x] Web UI
- [x] Protection against DNS rebinding (Host allowlist)
- [x] Docker image (distroless, non-root, read-only, amd64 + arm64)
- [ ] First release published to GHCR
