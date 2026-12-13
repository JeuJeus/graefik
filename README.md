# <img src="internal/web/ui/favicon.svg" width="40" height="40" alt=""> Graefik

[![ci](https://github.com/JeuJeus/graefik/actions/workflows/ci.yml/badge.svg)](https://github.com/JeuJeus/graefik/actions/workflows/ci.yml)
[![security](https://github.com/JeuJeus/graefik/actions/workflows/security.yml/badge.svg)](https://github.com/JeuJeus/graefik/actions/workflows/security.yml)
[![image](https://img.shields.io/github/v/tag/JeuJeus/graefik?sort=semver&label=ghcr.io&logo=docker)](https://github.com/JeuJeus/graefik/pkgs/container/graefik)
[![license: AGPL-3.0-or-later](https://img.shields.io/badge/license-AGPL--3.0--or--later-blue)](LICENSE)

Graefik combines the German word Grafik ('graphic' or 'chart') with Traefik,
and that's what it does: it turns your Traefik routers, services and
middlewares into a clear visual overview.

> **Note:** Graefik is a personal and independent project. It is not affiliated with,
> endorsed by or sponsored by Traefik Labs or any other company. Product names
> and trademarks belong to their respective owners.

![Graefik in dark mode: the routing graph from entrypoints through routers to services, beside the Exposure tab listing hosts worst first](res/img/screenshots/desktop-darkmode-exposure.png)

See how requests flow through a running Traefik: entrypoint → router →
middlewares → service, read live from the Traefik API (v3, read-only).
Beside the graph, the Exposure tab lists every host, worst first, with its ways
in: which entrypoint reaches it, from where (Internet, LAN or unknown), and which
middlewares guard it, or that no login does; then the findings, grouped by kind.
The Lanes tab lists each entrypoint's routers in the order Traefik tries them,
with priority and rule, and notes where that order is undefined.
The Trace tab shows where a URL arriving on an entrypoint goes: the verdict
(reaches a service, 404, redirected, rejected), the path through entrypoint,
routers and their middlewares to the service, and routers that might take the
request instead. Each way in on a host card has a Trace button that fills
the form (and runs it when the host and path are exact).
Graph and panel stay in step: clicking a router selects its hosts, lighting
every way into them and marking their cards; a host card's name, a finding,
a route or a trace lights its part of the graph and brings it into view.
A search in the header filters hosts by name, router or path, and "Findings
only" keeps the hosts the graph flags red or amber; press `?` for the keyboard
shortcuts. The page is light or dark as the system is, or as chosen with the
theme button in the header.

## Quick start

Run it next to Traefik, in the same Docker network, with Traefik's API enabled (`--api`):

```yaml
services:
  graefik:
    image: ghcr.io/jeujeus/graefik:latest
    environment:
      GRAEFIK_TRAEFIK_API_URL: http://traefik:8080
    ports:
      - "127.0.0.1:9000:9000" # reachable from this machine only
    read_only: true
    cap_drop: [ALL]
    security_opt:
      - no-new-privileges:true
```

Open <http://127.0.0.1:9000/>. The graph is also served as JSON at `GET /api/graph`, and
`GET /api/trace?entrypoint=<name>&url=<http(s) URL>` traces where Traefik would
route a request for that URL (the URL is only parsed, never requested).

Images: `ghcr.io/jeujeus/graefik` with tags `latest`, `X.Y` and
`X.Y.Z` ([all versions](https://github.com/JeuJeus/graefik/pkgs/container/graefik)),
for amd64 and arm64, with an SBOM and signed build provenance
(`gh attestation verify oci://ghcr.io/jeujeus/graefik:<version> --owner jeujeus`).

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
See the [threat model](docs/threat-model.md).

## Development

Needs Go and Node (see `.nvmrc`). Run `make ui` after cloning and after UI
changes; it generates the browser files Go embeds.

```sh
make demo                     # UI against a real Traefik (Docker): http://127.0.0.1:9000
go test -race ./...           # Go tests
npm test && npm run lint      # UI type check, tests, lint
golangci-lint run             # Go lint incl. gosec
go test -tags e2e ./e2e/...   # against a real Traefik (needs Docker)
```

Design: [architecture](docs/architecture.md) and [UI design](docs/ui-design.md).

## Contributing

Every change starts as an [issue](https://github.com/JeuJeus/graefik/issues/new/choose)
(a feature or a bug, each with its template), and is delivered by one pull
request that closes it. Labels plan the work (`next`, `later`) and name the
area (`area:ui`, `area:graph`, `area:api`, `area:ci`). Release notes are grouped
by the pull requests' labels.

## Screenshots

### Lanes, in light mode

![The Lanes tab: each entrypoint's routers in the order Traefik tries them, with priority, rule and middlewares](res/img/screenshots/desktop-lightmode-lanes.png)

### Keys and legend

![The help dialog over the Trace tab, listing the keyboard shortcuts and what each middleware chip means](res/img/screenshots/desktop-lightmode-trace-shortcuts.png)

### Tablet and phone

<p>
  <img src="res/img/screenshots/tablet-darkmode.png" width="74%" alt="Graefik on a tablet: the graph beside the Lanes tab">
  <img src="res/img/screenshots/mobile-darkmode.png" width="22.4%" alt="Graefik on a phone: the graph above a details sheet with the Exposure tab">
</p>

## License

[GNU Affero General Public License v3.0](LICENSE) or (at your option) any
later version (`AGPL-3.0-or-later`).
