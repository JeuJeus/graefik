# Architecture

## Goal

A web UI that shows how Traefik routes traffic: entrypoints → routers →
middlewares → services (→ servers), read live from a running Traefik instance.

## Decisions

| # | Decision | Rationale |
|---|----------|-----------|
| 1 | **Go** (1.26, toolchain pinned in `go.mod`) | Traefik's own language, single static binary, strong stdlib (`net/http`, `html/template`, `httptest`), `govulncheck`. |
| 2 | **Web UI** | Interactive exploration of the routing graph. |
| 3 | **Data from the Traefik API (live, read-only)** | Covers every provider (Docker, file, Kubernetes) uniformly. |
| 4 | **Rendering: vendored JS graph library** (e.g. Cytoscape.js) | Go serves JSON; a pinned, vendored copy of the library is embedded in the binary via `embed.FS`. No CDN; strict CSP. |
| 5 | **Access: local/internal only, no built-in auth** | Binds to `127.0.0.1` by default; exposing it is an explicit deployment choice (see threat model). |
| 6 | **Middlewares are router attributes, not graph nodes** | Traefik shares middlewares between routers; shared middleware nodes would show paths that don't exist (r1 → auth → svcB). Edges are only entrypoint → router → service. |
| 7 | **Functional core, imperative shell** | Domain code is pure functions over immutable values (no I/O, no input mutation), composed from small named functions; I/O stays in adapters and `main`. Matches the ports-and-adapters layout and makes the core trivially testable. Idiomatic Go wins: stdlib `slices`/`maps`/`iter` plus [`samber/lo`](https://github.com/samber/lo) for collection helpers (`Map`, `Filter`, `FlatMap`, `Uniq`, …) — the de facto standard, so no home-grown helpers. No monad/Option libraries (e.g. `samber/mo`) and no recursion in place of loops. |

## Traefik API facts (verified in Traefik v3.8.1 source, `pkg/api`, `pkg/server`)

- `GET /api/http/routers` returns router objects: `name` (always `name@provider`),
  `provider`, `entryPoints` (configured), `using` (effective — use this one),
  `middlewares`, `service`, `rule`, `parentRefs`, `status`
  (`enabled`/`warning`/`disabled`), `error` (list of messages).
- `service` and `middlewares` may be unqualified; Traefik qualifies them with the
  router's provider (`GetQualifiedName`). `parentRefs` are already qualified.
- Paginated: `per_page` (default 100), `page`; `X-Next-Page` header is the next
  page number, `1` when there is none.
- Multi-layer routing: child routers reference parents via `parentRefs` and have
  no entrypoints; parent routers have no service. A router needs a service or children.
- Router status and errors are kept in the graph (decision: show broken routes).

## Structure (ports & adapters)

```
cmd/traefik-routing-graph/   main: config from env, wiring, server startup
internal/graph/              domain: build graph from routing data (pure, no I/O)
internal/traefik/            adapter: read-only Traefik API client
internal/web/                adapter: HTTP handlers, JSON API, security headers, embedded assets
web/                         static frontend (HTML/JS/CSS, vendored graph lib)
```

Dependencies point inward: `web` and `traefik` depend on `graph`; `graph`
depends on nothing outside the standard library.

## Delivery slices (each test-first)

1. `graph`: build a graph from fixed routers/services/middlewares data.
2. `traefik`: API client tested against an `httptest` fake (timeouts, size limits, error handling).
3. `web`: `GET /api/graph` JSON endpoint + security headers.
4. Frontend: render the JSON with the vendored library.
5. Container image (distroless, non-root, read-only) and CI build/test/lint/vuln jobs.

## Toolchain

- Go 1.26+ (the `toolchain` line in `go.mod` auto-downloads the pinned patch release)
- `golangci-lint` v2 (`go install` or release binary)
- `govulncheck` (`go install golang.org/x/vuln/cmd/govulncheck@latest`)
- `pre-commit` (for the gitleaks hook)
