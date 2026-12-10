# Threat model

## Assets

- **Routing topology**: hostnames, paths, internal service URLs and IPs, middleware
  configuration. Valuable reconnaissance for an attacker.
- **Traefik API access**: the API exposes the whole runtime configuration.

## Trust boundaries

1. Browser ↔ this app (HTTP)
2. This app ↔ Traefik API
3. Traefik config sources (Docker labels, k8s objects, files) → Traefik → this app:
   anyone who can set a container label controls strings we render.

## Threats and mitigations

| Threat | Mitigation |
|--------|-----------|
| Unauthorized viewing of topology | No built-in auth (decision 5): listen on `127.0.0.1` by default; any other bind address must be set explicitly and documented as "internal network only". |
| DNS rebinding: a web page the operator visits re-resolves its domain to 127.0.0.1 and reads the API via the browser | Host allowlist (`GRAEFIK_ALLOWED_HOSTS`, loopback names by default, required when not listening on loopback); other hosts get 421. |
| Stored XSS via router rules, names, labels | JSON API only, no server-side HTML containing data; frontend inserts data via `textContent`, `setAttribute` (only into an `aria-label`; ids never come from data, classes only from known values) and the trace form's URL field `value` (plain text, never parsed as markup; entrypoint options are picked by index, never by a Traefik value), never `innerHTML`; strict CSP (`default-src 'none'`, only `script-src`/`style-src`/`img-src`/`connect-src 'self'`, no `unsafe-inline`/`unsafe-eval`). Verified in a real browser: e2e Traefik config contains HTML in router/middleware names, Playwright asserts no markup is created and no CSP violation occurs. |
| Clickjacking / MIME sniffing / cross-origin access | `Content-Security-Policy: frame-ancestors 'none'`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`; `Cross-Origin-Opener-Policy` and `Cross-Origin-Resource-Policy: same-origin` (no handle on our window, no embedding of our responses from other origins); `Permissions-Policy` turns off camera, microphone, geolocation, USB, payment and screen capture. |
| SSRF | Traefik API base URL comes only from server-side config (env), never from requests. `GET /api/trace` only parses the traced URL (absolute `http`/`https` with a host, at most 2048 bytes) and evaluates rules against it in Go; it never requests it. Bad input gets a fixed 400 message that doesn't echo it (unit tests; e2e checks a `file://` URL is a 400). |
| DoS via huge or slow Traefik responses | Client timeouts, response body size limit, server `ReadHeaderTimeout`/`ReadTimeout`/`WriteTimeout`. |
| Over-privileged Traefik API exposure | Traefik's API is reached on an internal network/entrypoint only, never `api.insecure` on a public entrypoint; the app only issues `GET`s. |
| Secrets leakage (e.g. basicAuth hashes, headers in middleware config) | The Traefik API returns full middleware config, credentials included. The client decodes middlewares through a field allowlist (`internal/traefik/middlewares.go`: name, type, status, `ipAllowList.sourceRange`, and the path rewrites `stripPrefix.prefixes`, `stripPrefixRegex.regex`, `replacePath.path`, `replacePathRegex.regex`/`replacement`, `addPrefix.prefix`, and the member names `chain.middlewares` only), so nothing else reaches memory, logs or JSON. Service server URLs lose their user info (`http://user:pass@host` → `http://host`); unparseable ones and ones without a `//host` (whose user info would hide in the opaque part) are left out. Query and fragment stay as Traefik lists them: its proxy takes only scheme, host and (with `preservePath`) path from a server URL (v3.8.1 `pkg/proxy/httputil`), so a secret there would be a misconfiguration without effect. Unit tests with secrets in every other field; e2e asserts the raw Traefik API exposes fake credentials (middleware config, server URL) and `/api/graph` does not. |
| Supply chain (Go modules, browser JS) | Minimal dependencies; `go.sum` and `package-lock.json` committed; `govulncheck` and `npm audit` in CI; npm install scripts disabled, exact versions, registry signatures verified; `go.mod` ignores `node_modules` so `go test/vet ./...` never compiles or runs Go code shipped inside npm packages; Dependabot with 7-day cooldown for npm; npm is build tooling only, nothing from it ships in the binary; actions pinned to SHAs; the release reads the Docker build cache only from its own tag run and `main` (GitHub scopes the cache per ref, so pull requests cannot feed the published image). |
| Container escape / lateral movement | Distroless static image, non-root user, read-only root FS, no Docker socket mount. |
| False sense of safety: an internet-facing entrypoint shown as LAN | The operator's `GRAEFIK_PUBLIC_ENTRYPOINTS` always wins. Otherwise "LAN" is only inferred from an entrypoint allow-list whose every source range lies in a private, loopback or link-local network (`internal/graph/zones.go`); wider, public or unparseable ranges, ambiguous unqualified names and anything else give "unknown", never "LAN"; the graph JSON marks an inferred zone (`zoneSource`) so the UI can say so. Known gap: the allow-list's `ipStrategy` (client IP taken from `X-Forwarded-For`) is not read, so an allow-list checking a spoofable header still counts as LAN. |
| Crafted router rules (from labels) crashing or stalling the parser | Rules are parsed by stdlib `go/parser` behind a 16 KiB length cap, and the syntax tree is accepted only through a whitelist of node types; anything else is an "invalid rule" kept on the router, never a panic. Fuzz test `FuzzParseRule` (seeds run with every `go test`). |
| Crafted parent routers (from labels) stalling the findings: each diamond of parents doubles the paths to the routers below | Ways in are judged by their root router and guard, each router's found once, never path by path (`internal/graph/exposure.go`); a test builds 16 stacked diamonds within 10 s. |
| A tampered theme in the browser's storage (another script or user on the same origin) | The only value the UI stores is the chosen theme (`localStorage`, key `graefik-theme`). It is read by `stored-theme.ts`, a classic same-origin script in the page's head (no inline script, the CSP stays unchanged), and only the exact values `light` and `dark` count; anything else is the system's theme. The value only ever becomes the root's `data-theme` attribute, one of three known words. |
| Error messages leaking internals | Log details server-side; return generic errors to clients. |
