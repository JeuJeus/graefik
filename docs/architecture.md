# Architecture

## Goal

A web UI that shows how Traefik routes traffic: entrypoints → routers →
middlewares → services (→ servers), read live from a running Traefik instance.

Related: [UI design](ui-design.md) (what the UI shows and why),
[threat model](threat-model.md), [browser demo](wasm-demo.md),
[CONTRIBUTING](../CONTRIBUTING.md) (tools, checks, tests).

## Decisions

| # | Decision | Rationale |
|---|----------|-----------|
| 1 | **Go** (minimum and exact toolchain pinned in `go.mod`) | Traefik's own language, single static binary, strong standard library, `govulncheck`. |
| 2 | **Web UI** | Interactive exploration of the routing graph. |
| 3 | **Data from the Traefik API (live, read-only)** | Covers every provider (Docker, file, Kubernetes) uniformly. |
| 4 | **Rendering: own SVG, no UI library** | Go serves JSON; the UI lays out and draws the graph itself. The compiled UI is embedded in the binary, so nothing comes from a CDN, no npm package runs in the browser and a strict Content Security Policy is possible. |
| 5 | **Access: local/internal only, no built-in auth** | Exposing it is an explicit deployment choice (see [threat model](threat-model.md)). |
| 6 | **Middlewares are router attributes, not graph nodes** | Traefik shares middlewares between routers; shared middleware nodes would show paths that don't exist (r1 → auth → svcB). Edges are only entrypoint → router → service. |
| 7 | **Functional core, imperative shell** | Domain code is pure functions over immutable values, trivially testable; I/O stays in adapters and `main`. Idiomatic Go wins over purity: the standard library plus [`samber/lo`](https://github.com/samber/lo) for collection helpers, no monad or Option libraries, no recursion in place of loops. The linters enforce what they can; mutation of values in general stays a review matter. |
| 8 | **UI in TypeScript, npm as build tooling only** | Functional TypeScript (strict, readonly types, pure functions), compiled by `tsc` without a bundler; tests run the sources directly with `node --test`. The compiled files are generated, not committed. TypeScript stays at 6 until typescript-eslint supports 7. How npm is hardened: [threat model](threat-model.md), "Supply chain". |

## Traefik API facts

What the graph relies on and the code alone doesn't make obvious, as of Traefik
v3.8.1. `e2e/apifacts_test.go` checks the API's shapes against a real Traefik.

**Names**

- Names are `name@provider`. A router's `service` may lack the provider: it is
  then the router's own. `using` holds a router's effective entrypoints,
  `entryPoints` only the configured ones.
- A root router on several entrypoints, some of which have settings of their
  own (middlewares, TLS, …), is split into one copy per such entrypoint, named
  `<ep>-<name>`; the other entrypoints stay on the unsplit router.
- An entrypoint redirect is the internal router `<ep>-to-<target>@internal`
  with the service `noop@internal`. In that name each run of characters other
  than letters and digits becomes `-` (`web_plain` → `web-plain-to-…`).

**Middlewares**

- Entrypoint middlewares are **prepended** to the router's own in
  `/api/http/routers`; child routers never get them. Unqualified ones take each
  router's provider. The graph counts them as the entrypoint's only when the
  router has a single entrypoint and its chain starts with exactly that
  entrypoint's list.
- `/api/http/middlewares` returns the **full config, credentials included**;
  Graefik reads it only through a field allowlist
  ([threat model](threat-model.md), "Secrets leakage").
- A middleware's `type` is its config field name in lower case (`ipallowlist`),
  for a plugin the key the user chose in the static configuration. The graph
  maps types to protection roles (`allow`, `ban` for CrowdSec plugins, `login`,
  `redirect`, `other`); one a router references but Traefik doesn't list is
  `missing`.
- A chain lists its members as configured; unqualified ones take the chain's
  provider. It keeps the role `other`; the trace and the findings look at its
  members instead.

**Which router takes a request**

- Each entrypoint has one handler for TLS routers and one for the rest, so the
  two never compete. A handler holds only enabled root routers and tries them by
  priority, highest first; equal priorities go by `providers.precedence`.
  Anything still equal is left in undefined order.
- The graph reports as ties the pairs left undefined whose hosts may overlap.
  Equal priority alone is common, because the default priority is the rule's
  length. Pairs only the precedence decides are listed apart, since it is
  assumed (see [Known limits](#known-limits-accepted)).
- Traefik disables a router whose priority is above MaxInt64−1000, so user
  routers never tie with the API and dashboard routers. An entrypoint redirect
  takes its configured priority, so it can tie with them.
- Child routers name their parents in `parentRefs` and have no entrypoints;
  parents have no service. A matching parent runs its middlewares, then tries its
  children like an entrypoint its routers; no matching child means 404. Children
  with errors, even warnings, are left out.
- The Kubernetes Gateway provider uses this too: each listener is a router on
  its entrypoint, each HTTPRoute a child of it.

**What happens to the request before routing**

- The entrypoint decodes escaped unreserved characters and, with
  `http.sanitizePath` (on by default), resolves dot segments and duplicate
  slashes, so `/x/../admin` is routed as `/admin`. The trace does the same with
  each entrypoint's own options.
- `http.encodedCharacters` is missing unless configured; then the API leaves out
  the fields that are false. A denied character gets a 400 from the matching root
  router before any middleware runs, entrypoint middlewares and redirects
  included.
- The API reports `http.encodeQuerySemicolons` only when it is true.

**Zones**: Traefik doesn't know which entrypoints face the internet, because
ports are published and forwarded outside it. The [threat model](threat-model.md)
("False sense of safety") says how Graefik decides.

## Findings

Router status and errors are kept in the graph (decision: show broken routes).
`findings` in the JSON lists what an operator should look at, each naming
its `node` (and `router` for router findings) and the `check` that found
it (one stable name per kind of finding), with a level
`error`/`warning`/`note`, a router's hosts, a fixed title and
a detail that may hold Traefik's untrusted error texts
(`internal/graph/findings.go`). A disabled router is an error, and so is a
child router with warnings (its parent leaves it out) or with an unknown
status (Traefik v3.8.1 reports only enabled, disabled and warning; taken
as left out, as the trace takes it); a root router with warnings or an
unknown status is a warning.
A router with a service that a public entrypoint reaches without a `login`
or redirect middleware is a note (it may be meant to be open;
`internal/graph/exposure.go`). A child is judged through its parents: their
entrypoints and middlewares, chains expanded, count with its own. Only
`login` counts as protection so far, not allow-lists. Serving a LAN-only
entrypoint without a login is no finding: that is a common, deliberate
setup.
A router serving without a login on entrypoints where a router with the
identical rule asks for one elsewhere is a note too: the login can be
bypassed. A way in that redirects first serves nothing and isn't compared.
Each router with a service lists its `ways` in the JSON: per entrypoint
that reaches it (through its parents for a child), the `guard` that first
stops a request there, `none`, `login` or `redirect`. On an entrypoint
whose redirect router comes before the root router in that entrypoint's
order, the guard is `redirect`: that router matches every host, so no
request reaches the root router there (with the default priority
`MaxInt64-1` that is every user router; a lowered
`redirections.entryPoint.priority` lets higher ones serve). Such a way is
no exposure, and the "tried before a login" note skips it.
A serving root router without a login that an entrypoint tries before a
router with a login for a host name they share is a note as well: the first
match wins, so its requests skip that login (`internal/graph/priority.go`).
Where only the assumed provider precedence puts it first, or equal
priority within one provider leaves the order undefined, the detail says so.
A middleware that both the entrypoint prepends and the router's own part
runs (chains expanded) is a warning: it runs twice, and a rewrite run twice
changes the request (`internal/graph/duplicates.go`).
A service no router uses is a note (Traefik's own `@internal` services
aside), and so is an entrypoint of unknown zone through which routers serve
without a login: graefik can't tell whether it faces the internet.

## Known limits (accepted)

What the API doesn't report is assumed to be Traefik's default:

- `providers.precedence`, which decides between routers of equal priority from
  different providers.
- CNAME flattening, off: rules are matched against the request's host only.

The trace works on the URL alone:

- Rules that depend on more (method, headers, client IP) are undecidable; their
  routers are reported as ones that may take the request first.
- A redirect to a port instead of an entrypoint (`to: ":443"`) and a redirect
  middleware end the trace. The client would send a new request, which can be
  traced on its own.
- Each `/api/trace` rebuilds the whole graph, findings included, so a failing
  build also fails traces (502). Traces are rare and manual.
- The trace handler's 500 branch is not tested: no input reaches it today.

The graph and its findings:

- A rule nested deeper than 100 levels is shown as invalid, though Traefik still
  routes it. The cap protects the parser ([threat model](threat-model.md),
  "Crafted router rules").
- A rule in Traefik's v2 syntax (`ruleSyntax`) is flagged as unsupported, not
  read.
- A child's `effectiveHosts` (its parents' hosts narrowed by its own) are
  approximate where either side has a `HostRegexp` or wildcard: patterns aren't
  compared, the child's own names stand in.
- Only a `login` middleware counts as protection. A private allow-list on a
  public entrypoint does not.
- The "tried before a login" finding compares root routers only, not children.
- Services that refer to other services (weighted, mirroring, failover) are not
  followed: a service used only through one is reported as unused, and
  `noop@internal` used that way still counts as a placeholder.

The UI:

- It decides a way's risk itself (`model/gates.ts`), from the finding checks Go
  sends.
- The lint rule `prefer-immutable-types` is off for its sources, because of a
  cache bug in the pinned `is-immutable-type`.

## Structure (ports & adapters)

```
cmd/graefik/                 main: config from env, wiring, server; `export-snapshot`
cmd/wasm/                    WebAssembly entry for the browser demo
internal/rule/               domain: parse router rules, evaluate them on a request
internal/graph/              domain: build graph and findings from routing data
internal/trace/              domain: follow a request URL through the routing
internal/response/           pure: graph and trace as the JSON the UI reads
internal/browser/            pure: answers for a snapshot, as the HTTP adapter would give them
internal/traefik/            adapter: read-only Traefik API client
internal/traefik/wire/       pure: the Traefik API's JSON, converted to the graph model
internal/web/                adapter: HTTP handlers, security headers, embedded UI
internal/web/ui/             the UI (HTML, CSS, TypeScript in src/)
e2e/                         tests against a real Traefik, in Docker and Kubernetes
deploy/kubernetes/           manifests
website/                     project website and the page of the browser demo
```

In `internal/web/ui/src/`, each pane has its own folder and imports only
`model/`, which holds what the panes share. `shell/` alone touches the DOM and
the network and connects the panes. ESLint enforces both.

### Components

Solid arrows are Go imports and point inward, to the pure domain; dotted arrows
happen at run time or at build time.

```mermaid
flowchart TD
  ui["UI<br/>internal/web/ui"]

  subgraph entry["Entry points"]
    main["cmd/graefik"]
    wasm["cmd/wasm"]
  end

  subgraph adapters["Adapters (I/O)"]
    web["internal/web"]
    traefik["internal/traefik"]
  end

  subgraph translation["Pure translation"]
    browser["internal/browser"]
    response["internal/response"]
    wire["internal/traefik/wire"]
  end

  subgraph domain["Pure domain"]
    trace["internal/trace"]
    graphPackage["internal/graph"]
    rule["internal/rule"]
  end

  ui -. "/api over HTTP" .-> web
  ui -. "live demo:<br/>calls the module" .-> wasm
  web -. "embeds" .-> ui

  main --> web
  main --> traefik
  main --> wire
  wasm --> browser
  wasm --> response

  web --> response
  web --> trace
  traefik --> wire

  browser --> wire
  browser --> response
  browser --> trace
  response --> trace

  trace --> graphPackage
  trace --> rule
  graphPackage --> rule
```

Arrows into `internal/graph`, the shared model, are drawn only from within the
domain: every other Go package here except `cmd/wasm` imports it too.

### Request flow

```mermaid
sequenceDiagram
  participant browser as Browser (UI)
  participant web as internal/web
  participant source as Source (cmd/graefik)
  participant api as Traefik API
  participant core as graph and trace

  Note over browser,core: Loading the graph
  browser->>web: GET /api/graph
  web->>source: current snapshot
  source->>api: routers, entrypoints, middlewares, services<br/>(GET through internal/traefik, page by page)
  api-->>source: JSON
  source->>core: graph.Build(routing)
  core-->>source: graph and findings
  source-->>web: snapshot (routing and graph)
  web-->>browser: graph JSON (internal/response)
  browser->>browser: check the JSON, draw graph and panes

  Note over browser,core: Tracing a URL
  browser->>web: GET /api/trace?entrypoint=…&url=…
  web->>source: current snapshot
  source->>api: the same four lists
  api-->>source: JSON
  source->>core: graph.Build(routing)
  source-->>web: snapshot
  web->>core: trace.Request(routing, entrypoint, url)
  Note right of core: the URL is parsed,<br/>never requested
  core-->>web: hops
  web-->>browser: trace JSON (internal/response)
```

Requests that arrive while a fetch is running share it, so several tabs don't
multiply the load on Traefik. A fetch that fails answers `502` with a fixed
message; the details go to the log.

The JSON names nodes by id (`router:app@file`) wherever it refers to one; the UI
looks names up and never builds ids. A router's `priority` is sent as text: JSON
numbers lose precision near MaxInt64, where Traefik's internal routers sit.

In the browser demo a WebAssembly module answers instead of the server: see
[browser demo](wasm-demo.md).

## Deployment

Graefik runs next to Traefik, in Docker or in Kubernetes, from the same image. It
reads only Traefik's API and needs neither the Docker socket nor the Kubernetes
API.

| | Docker (Compose example in the README) | Kubernetes (`deploy/kubernetes/graefik.yaml`) |
|---|---|---|
| Reaching Traefik's API | the Docker network; the port is not published | a cluster Service |
| Reaching Graefik | port published on `127.0.0.1` | `kubectl port-forward` to a ClusterIP Service |
| Probes | none | `/api/version`, which needs no Traefik, with a `Host: localhost` header: the kubelet would send the pod IP, which the host allowlist answers with 421 |

The container's limits and the NetworkPolicy are in the
[threat model](threat-model.md); in Kubernetes the namespace also enforces the
`restricted` Pod Security Standard. The manifests are plain YAML, without Helm,
Kustomize or an Ingress. The file's image tag is `latest`; pinning it is the
operator's job.
