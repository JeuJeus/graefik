# <img src="internal/web/ui/favicon.svg" width="40" height="40" alt=""> Graefik

[![ci](https://github.com/JeuJeus/graefik/actions/workflows/ci.yml/badge.svg)](https://github.com/JeuJeus/graefik/actions/workflows/ci.yml)
[![coverage GO](https://img.shields.io/endpoint?url=https%3A%2F%2Fgraefik.de%2Fcoverage-go.json)](.github/workflows/ci.yml)
[![coverage TS](https://img.shields.io/endpoint?url=https%3A%2F%2Fgraefik.de%2Fcoverage-ts.json)](.github/workflows/ci.yml)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/JeuJeus/graefik/badge)](https://scorecard.dev/viewer/?uri=github.com/JeuJeus/graefik)
[![go](https://img.shields.io/github/go-mod/go-version/JeuJeus/graefik)](go.mod)
[![lint: golangci-lint](https://img.shields.io/badge/lint-golangci--lint-00add8?logo=go)](.golangci.yml)
[![TypeScript](https://img.shields.io/github/package-json/dependency-version/JeuJeus/graefik/dev/typescript?logo=typescript)](package.json)
[![ESLint: functional programming](https://img.shields.io/badge/ESLint-functional-4b32c3?logo=eslint)](eslint.config.js)
[![Traefik v3](https://img.shields.io/badge/Traefik-v3-24a1c1?logo=traefikproxy)](https://doc.traefik.io/traefik/)
[![image](https://img.shields.io/github/v/tag/JeuJeus/graefik?sort=semver&label=ghcr.io&logo=docker)](https://github.com/JeuJeus/graefik/pkgs/container/graefik)
[![platforms: amd64 | arm64](https://img.shields.io/badge/platforms-amd64%20%7C%20arm64-lightgrey?logo=linux)](https://github.com/JeuJeus/graefik/pkgs/container/graefik)
[![license: AGPL-3.0-or-later](https://img.shields.io/badge/license-AGPL--3.0--or--later-blue)](LICENSE)

Graefik draws your Traefik v3 routing as a live graph (entrypoint → router →
middlewares → service), read-only from the Traefik API.

Routing spread across labels and files is hard to follow. Traefik's dashboard
shows each router on its own; Graefik shows them together, what is exposed, and
where a request goes.

Try it without Traefik: the [live demo](https://graefik.de/demo.html) runs in your browser on sample data or a snapshot you load ([how it works](docs/wasm-demo.md)). The [website](https://graefik.de/) gives the overview; this
README is the source of truth for the details.

![Graefik in dark mode: the routing graph from entrypoints through routers to services, beside the Exposure tab listing hosts worst first](res/img/screenshots/desktop-darkmode-exposure.png)

Beside the graph, three tabs answer the questions you'd otherwise dig through
labels for:

- **What is exposed, and how is it guarded?** *Exposure* lists every host,
  worst first, with its ways in (Internet, LAN or unknown), which middlewares
  protect it, which hosts have no login at all, and the findings grouped by kind.
- **Which router takes the request?** *Lanes* lists each entrypoint's routers
  in the order Traefik tries them, with priority and rule, and notes where that
  order is undefined.
- **Where does this URL end up?** *Trace* gives the verdict (service, 404,
  redirect, rejected), the path to it, and the routers that might take the
  request instead.

![Graefik in use: filtering to the at-risk hosts, selecting a router and a host, tracing a URL, switching tabs and the theme](res/img/screenshots/usage.gif)

Graph and tabs stay in step: select a router, host, finding or trace and its
part of the graph lights up. Search and filter hosts in the header; press `?`
for the keyboard shortcuts. A **?** on a service that looks out of place
(`noop@internal` behind entrypoint redirects, an unused Docker default
service) says where it comes from.

## How it fits in

```mermaid
flowchart LR
  browser["Your browser"] -- "HTTP, on 127.0.0.1<br/>by default" --> graefik["Graefik"]
  graefik -- "GET only<br/>(read-only)" --> api["Traefik API"]
```

Graefik changes nothing in Traefik, and the browser never talks to the Traefik
API itself.

## Quick start

Run it next to Traefik, with Traefik's API enabled: in Docker or in Kubernetes.
Either way Graefik reaches the API over the internal network, so that port is
never published, and neither needs access to the Docker socket or the
Kubernetes API.

| | Docker | Kubernetes |
|---|---|---|
| Reaches Traefik's API | over the Docker network (`http://traefik:8080`) | over a cluster Service (`http://traefik.edge.svc:8080`) |
| You reach Graefik | published on `127.0.0.1:9000` | `kubectl port-forward` (Service is ClusterIP only) |
| Hardening | `user`, `read_only`, `cap_drop`, `no-new-privileges` | the same as `securityContext`, plus no service account token and a NetworkPolicy |

### Docker

`--api.insecure=true` serves Traefik's API on its `traefik` entrypoint
(port 8080): don't publish that port.

```yaml
services:
  graefik:
    image: ghcr.io/jeujeus/graefik:latest
    user: "65532:65532" # non-root, whatever the image declares
    environment:
      GRAEFIK_TRAEFIK_API_URL: http://traefik:8080
    ports:
      - "127.0.0.1:9000:9000" # reachable from this machine only
    read_only: true
    cap_drop: [ ALL ]
    security_opt:
      - no-new-privileges:true
```

Open <http://127.0.0.1:9000/>.

### Kubernetes

[`deploy/kubernetes/graefik.yaml`](deploy/kubernetes/graefik.yaml) holds plain
manifests (no Helm): a `graefik` namespace, a Deployment, a ClusterIP Service
and a NetworkPolicy. They expect Traefik's API in a Service
`traefik.edge.svc:8080` (the pods labelled `app: traefik` in namespace `edge`);
change `GRAEFIK_TRAEFIK_API_URL` and the NetworkPolicy's selectors together if
yours lives elsewhere (and its DNS rule if your resolver is not CoreDNS in
`kube-system`), and pin the image to a version tag. The pod runs as
non-root with a read-only root filesystem, all capabilities dropped, no
privilege escalation, no service account token (it needs no RBAC) and resource
limits. The NetworkPolicy lets it out to Traefik's API and the cluster DNS only
(your cluster needs a CNI that enforces NetworkPolicies).

```sh
kubectl apply -f deploy/kubernetes/graefik.yaml
kubectl --namespace graefik port-forward svc/graefik 9000:9000
```

Open <http://localhost:9000/>. The Service is ClusterIP only: nothing is exposed
outside the cluster unless you add an Ingress or route yourself, and then the
authentication that goes with it.

### Using it

Chromium-based browsers can install Graefik as an app
with its own window and icon (from `127.0.0.1`, `localhost` or over HTTPS).
Installing stores no routing data: there is no service worker and no cache, the
app shows live data like the tab does.

No Traefik at hand? Clone the repository and run `make demo` (needs Go, Node and
Docker): it starts a Traefik with example routes and Graefik against it.

Images: `ghcr.io/jeujeus/graefik` with tags `latest`, `X.Y` and
`X.Y.Z` ([all versions](https://github.com/JeuJeus/graefik/pkgs/container/graefik)),
for amd64 and arm64.

## Export a snapshot

`graefik export-snapshot` reads the same Traefik API once and writes its routers,
entrypoints, middlewares and services as one JSON file to standard output. The
file keeps the fields Graefik shows and no middleware secrets, and records
`GRAEFIK_PUBLIC_ENTRYPOINTS`. It needs only `GRAEFIK_TRAEFIK_API_URL` (and
optionally `GRAEFIK_TRAEFIK_TIMEOUT`), for example:

```sh
docker run --rm -e GRAEFIK_TRAEFIK_API_URL=http://traefik:8080 \
  ghcr.io/jeujeus/graefik:latest export-snapshot > snapshot.json
```

(Run it on Traefik's Docker network, e.g. with `--network`.)

## API

The graph is also served as JSON at `GET /api/graph`, and
`GET /api/trace?entrypoint=<name>&url=<http(s) URL>` traces where Traefik would
route a request for that URL (the URL is only parsed, never requested).
`GET /api/version` reports the version Graefik was built as: the release tag
(`v1.2.3`) in a release image, `dev` in any other build. The UI shows it in its
footer, linked to the release notes, so anyone who may open the UI sees it.

## Configuration

| Variable                     | Default         | Meaning                                                  |
|------------------------------|-----------------|----------------------------------------------------------|
| `GRAEFIK_TRAEFIK_API_URL`    | — (required)    | Traefik API base URL, `http(s)://`, no credentials       |
| `GRAEFIK_LISTEN_ADDR`        | `:9000` (image) | Address the tool listens on inside the container         |
| `GRAEFIK_TRAEFIK_TIMEOUT`    | `5s`            | Timeout per request to the Traefik API                   |
| `GRAEFIK_ALLOWED_HOSTS`      | loopback names¹ | Comma-separated host names the tool may be reached by    |
| `GRAEFIK_PUBLIC_ENTRYPOINTS` | — (none)        | Comma-separated entrypoints reachable from the internet² |

¹ `localhost`, `127.0.0.1`, `::1` (set in the image; outside it, the default when
listening on loopback only, otherwise required). Requests for any other host get
`421`, which blocks DNS rebinding. Reaching it via a reverse proxy? Add that host name.

² Traefik can't know which ports are forwarded from the internet. Entrypoints
listed here are shown as **public**. Others are shown as **LAN (inferred)** when
an entrypoint middleware is an IP allow-list admitting only private, loopback or
link-local ranges and takes the client address from the connection (not from
`X-Forwarded-For`), otherwise as **unknown**.

## Security

The graph reveals your internal routing. The tool has no login: publish its port
on localhost only, or put it behind authentication. The image is distroless,
runs as non-root and works with a read-only filesystem and no capabilities.
Each image comes with an SBOM and signed build provenance
(`gh attestation verify oci://ghcr.io/jeujeus/graefik:<version> --owner jeujeus`).
See the [threat model](docs/threat-model.md). Report vulnerabilities privately,
not as a public issue: see the [security policy](SECURITY.md).

## How it's built

Graefik is built with the assistance of AI, under strict test-driven
development. Nothing merges without the [CI](.github/workflows/ci.yml) passing:
race tests, linters including gosec, govulncheck and gitleaks, with the measured
test coverage (Go and TypeScript, browser tests included) in the badges above.
[CodeQL](.github/workflows/codeql.yml) scans the code; the OpenSSF [Scorecard](.github/workflows/scorecard.yml)
rates the repository's practices. Design and risks: [architecture](docs/architecture.md), [threat model](docs/threat-model.md).

## Development

Needs Go and Node (see `.nvmrc`). Run `make ui` after cloning and after UI
changes; it generates the browser files Go embeds.

```sh
make demo                     # UI against a real Traefik (Docker): http://127.0.0.1:9000
make screenshots              # retake res/img/screenshots/ (Docker, cwebp, ffmpeg): PNG and usage GIF for the README, WebP for the website
go test -race ./...           # Go tests
npm test && npm run lint      # UI type check, tests, lint
golangci-lint run             # Go lint incl. gosec
go test -tags e2e ./e2e/...   # against a real Traefik (needs Docker)
scripts/install-k8s-tools.sh  # pinned kind, kubectl and Traefik CRDs into bin/, for:
go test -timeout 20m -tags e2e_k8s ./e2e/k8s/...  # against Traefik in a throwaway kind cluster (needs Docker)
npm run test:website          # the project website (website/) in a browser
```

The Kubernetes e2e covers Traefik's CRD provider (IngressRoute and Middleware
in two namespaces, including a Middleware from another namespace and a
reference to one that does not exist) and its Ingress provider (annotations for
the entrypoint, a Middleware of the CRD provider and TLS): the tests read Traefik's
API and check the graph, the findings and the trace graefik makes of it. The
Gateway API provider (a Gateway, HTTPRoutes with a header filter and an
ExtensionRef to a Traefik Middleware, and a host shared with a CRD route) is
covered the same way, and so is graefik itself, deployed in the cluster from
`deploy/kubernetes/` (the image of the working tree, hardening, ClusterIP
Service, NetworkPolicy, the graph through a port-forward).

kind does not start on Docker's zfs storage driver. On such a host the
Kubernetes e2e runs kind in a throwaway QEMU/KVM VM instead, which it starts
and stops itself (needs `/dev/kvm`, `qemu-system-x86_64`, `qemu-img`,
`genisoimage` and `ssh`; the first run downloads a pinned Ubuntu cloud image
into `~/.cache/graefik-e2e/`). Details in the [architecture](docs/architecture.md).

Design: [architecture](docs/architecture.md) and [UI design](docs/ui-design.md).

`make screenshots` takes every screenshot against the demo routing of
`e2e/dynamic.yaml`, in light and dark, makes the WebP versions the website
loads and the usage GIF (one screenshot per step, cross-faded by ffmpeg, so the
same UI gives the same GIF; it ends on its first frame, so it loops without a
jump). A pull request that changes the UI, that routing or the list of shots
must commit retaken images after its last such change: the
[screenshots check](.github/workflows/screenshots.yml) fails otherwise, so the
README and the website never show an older UI than the one they ship with. If
nothing looks different, tick "no visual change" in the pull request description.

## Screenshots

### Lanes, in light mode

![The Lanes tab: each entrypoint's routers in the order Traefik tries them, with priority, rule and middlewares](res/img/screenshots/desktop-lightmode-lanes.png)

### Keys

![The Keys dialog over the Trace tab, listing the keyboard shortcuts](res/img/screenshots/desktop-lightmode-trace-shortcuts.png)

### Tablet and phone

<p>
  <img src="res/img/screenshots/tablet-darkmode.png" width="74%" alt="Graefik on a tablet: the graph beside the Lanes tab">
  <img src="res/img/screenshots/mobile-darkmode.png" width="22.4%" alt="Graefik on a phone: the graph above a details sheet with the Exposure tab">
</p>

## Contributing

[CONTRIBUTING](CONTRIBUTING.md) explains how to set up the project, run the
checks and get a change accepted.

## License

[GNU Affero General Public License v3.0](LICENSE) or (at your option) any
later version (`AGPL-3.0-or-later`).

## Name and affiliation

The name is German *Grafik* ('graphic') plus Traefik. Graefik is a personal and
independent project. It is not affiliated with, endorsed by or sponsored by
Traefik Labs or any other company. Product names and trademarks belong to their
respective owners.
