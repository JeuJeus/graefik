# Live demo in the browser (WebAssembly)

Live at <https://graefik.de/demo.html> and embedded in the start page.

Graefik's core (rule parsing, graph, findings, trace) is pure Go with no I/O.
Compiled to WebAssembly it runs inside the page and answers the UI's two
questions, `/api/graph` and `/api/trace`, from a snapshot instead of a Traefik instance.

## How it works

```mermaid
flowchart LR
  api["Traefik API"] -- "graefik export-snapshot" --> file[("snapshot.json")]

  subgraph page["Demo page in the visitor's browser"]
    direction LR
    ui["Graefik UI"]
    source["Source seam<br/>HTTP or Wasm"]
    wasm["graefik.wasm<br/>graph(snapshot)<br/>trace(snapshot, entrypoint, url)"]
    ui --> source
    source -- "snapshot text,<br/>entrypoint, URL" --> wasm
    wasm -- "same JSON as /api" --> source
  end

  file -- "sample, or loaded<br/>by the visitor" --> source
```

The UI does not know where its answers come from: in the binary the source
seam (`shell/source.ts`) calls `/api`, in the demo the module.

```mermaid
flowchart TD
  entry["cmd/wasm<br/>binds graefik.graph / graefik.trace"] --> browser["internal/browser<br/>snapshot text to answers"]
  browser --> wire["internal/traefik/wire<br/>Traefik JSON to routing"]
  browser --> response["internal/response<br/>graph and trace as JSON"]
  response --> core["internal/graph, trace, rule"]
  wire --> core
```

All of these are pure and shared with the server, which uses `wire` and
`response` through its HTTP adapters. The module never links `net/http`; a
test keeps it out.

## The snapshot

One JSON object: `routers`, `entrypoints`, `middlewares` and `services` as
Traefik's API lists them, plus `publicEntrypoints` (graefik's
`GRAEFIK_PUBLIC_ENTRYPOINTS`). `graefik export-snapshot` writes it with
middleware secrets and server credentials already removed.

The UI passes the text to the module untouched. Parsing it in JavaScript would
round Traefik's priority `9223372036854775806` (MaxInt64−1), which Go then
rejects.

## Security

```mermaid
flowchart LR
  input["Loaded JSON<br/>untrusted"] --> caps["size caps<br/>(16 MiB, URL 2048)"]
  caps --> decode["decode with allowlist<br/>(secrets dropped)"]
  decode --> core["pure core"]
  core --> text["UI renders as textContent only"]
  csp["demo page CSP:<br/>script-src self, wasm-unsafe-eval<br/>connect-src self"] -. "no other host reachable" .- text
```

- A loaded snapshot is untrusted input and is handled like a Traefik response.
- `'wasm-unsafe-eval'` allows compiling the module, not `eval()` of strings.
  Only the demo page has it; the start page keeps its script-hash policy.
- A snapshot never leaves the tab: a browser test asserts that loading one
  makes no network request.

## Website

- `demo.html` is built by `scripts/build-demo-page.mjs` from the UI's own
  `index.html`, adding the CSP (a meta element; Pages sends no headers),
  `<meta name="graefik-wasm">` (switches the UI to the module),
  `<meta name="graefik-sample">` (`website/demo/sample.json`, shown at once)
  and the demo bar.
- The demo bar looks like a browser's tab strip, so it is not mistaken for part
  of graefik. Its Load JSON opens the UI's snapshot dialog; Restore sample data
  reloads the page. A loaded snapshot the module rejects opens an error popup
  titled "Snapshot not loaded" (a fixed message, never the text); the graph is
  cleared, as for any failed load.
- The start page frames the demo when the screen is at least 48rem wide and
  WebAssembly is available; otherwise it keeps the screenshot. The frame is
  created only after the page's `load` event, so the module does not compete
  with the page. Until the demo has drawn its graph the screenshot stays, at the
  demo's size so nothing jumps, under a loading indicator; the demo tells the
  page by `postMessage` (same origin) when it is ready or failed. Only the
  demo's first answer counts: a snapshot that fails to load later does not turn
  the working demo into a failure. A load that stalls fails after 45 seconds.
  On failure the card says the demo didn't load and offers Try again, which
  reloads the page and takes focus; it has no full-screen link, since that page
  runs the same module. The card is one `role="status"` element whose text
  changes, so screen readers announce both states. The screenshot is blurred
  while loading and after a failure, so the card stands out.
  The demo page on its own blurs everything, its bar included, behind the same
  card.
- Site and demo share the stored theme (`graefik-theme`, same origin) and
  follow each other's changes through the `storage` event.

## Build and test

The binary and the Docker image use standard Go. The demo's module uses
TinyGo: about 0.7 MB gzipped instead of 1.9 MB, for the same answers.

- `scripts/build-wasm.sh <dir>`: the module and TinyGo's `wasm_exec.js`
- `scripts/test-wasm.sh`: the core packages' tests under TinyGo
- `npm run test:wasm`: the UI against the module, in Chromium
- `npm run test:website`: the assembled site (`scripts/build-website.sh`)

The build scripts run TinyGo in Docker, in the image pinned in
`scripts/tinygo/Dockerfile`, so the only thing to install is Docker.
Dependabot proposes new TinyGo versions there; CI's `wasm` job tests each one.
A new TinyGo can lag a new Go release by a few weeks, so a Go update may wait
for it.

TinyGo's stacks do not grow. The build gives them 256 KB. The rule parser
refuses deep nesting before it recurses, and parent routers and chain
middlewares are walked without recursion, so a hostile snapshot cannot
overflow them.
