# Live demo in the browser (WebAssembly)

Live at <https://graefik.de/demo.html> and embedded in the start page. 

Graefik's core (rule parsing, graph, findings, trace) is pure Go with no I/O.
Compiled to WebAssembly it runs inside the page, so a visitor can try the real
UI with no server and no Traefik. The same code answers the same two questions
the server answers today, `/api/graph` and `/api/trace`.

## How it works

```mermaid
flowchart LR
  subgraph traefik["Traefik (not needed by the demo)"]
    api["Traefik API<br/>routers, entrypoints,<br/>middlewares, services"]
  end
  api -- "snapshot export<br/>(one JSON file)" --> file[("snapshot.json")]

  subgraph page["Demo page in the visitor's browser"]
    direction LR
    ui["Graefik UI<br/>(unchanged TypeScript)"]
    source["Source seam<br/>HTTP or Wasm"]
    wasm["graefik.wasm<br/>graph(snapshot)<br/>trace(snapshot, entrypoint, url)"]
    ui -- "graph / trace request" --> source
    source -- "snapshot text,<br/>entrypoint, URL" --> wasm
    wasm -- "same JSON as /api" --> source
    source --> ui
  end

  file -- "bundled demo data,<br/>or loaded by the visitor<br/>(processed locally)" --> source
```

The UI does not know where its answers come from. In the server build the
source seam is `fetch("/api/...")`; in the demo it calls the Wasm module with
the snapshot text.

## Code layout

```mermaid
flowchart TD
  rule["internal/rule<br/>parse and evaluate rules (pure)"]
  graphPkg["internal/graph<br/>graph and findings (pure)"]
  trace["internal/trace<br/>follow a URL (pure)"]
  view["internal/response<br/>graph and trace as JSON (pure)"]
  decode["internal/traefik/wire<br/>Traefik JSON to graph.Routing (pure)"]
  client["internal/traefik<br/>HTTP client (adapter)"]
  web["internal/web<br/>HTTP handlers (adapter)"]
  main["cmd/graefik<br/>server"]
  browser["internal/browser<br/>snapshot text to answers (pure)"]
  entry["cmd/wasm<br/>js and wasm build tag"]

  graphPkg --> rule
  trace --> graphPkg
  trace --> rule
  view --> graphPkg
  view --> trace
  decode --> graphPkg
  client --> decode
  web --> view
  main --> web
  main --> client
  entry --> browser
  browser --> view
  browser --> decode
```

Dependencies point inward, as before. The JSON response types
(`internal/response`) and the decoding of Traefik's JSON
(`internal/traefik/wire`) are pure packages shared by the HTTP adapter and the
Wasm entry, so the module never links `net/http` (about 0.6 MB gzipped; a test
keeps it out).

## One request, from the visitor's side

```mermaid
sequenceDiagram
  actor V as Visitor
  participant P as Demo page
  participant S as Source seam
  participant W as graefik.wasm
  V->>P: opens the demo page
  P->>S: load graph
  S->>W: graph(bundled snapshot)
  W-->>S: graph JSON
  S-->>P: drawn: Exposure, Lanes, graph
  V->>P: loads own JSON (file or paste)
  P->>S: use this snapshot, reload
  S->>W: graph(snapshot text)
  W-->>S: graph JSON, or an error status
  S-->>P: drawn, or "Routing data unavailable"
  V->>P: traces a URL
  P->>S: trace(entrypoint, URL)
  S->>W: trace(snapshot text, entrypoint, URL)
  W-->>S: hops, or a fixed error text
  S-->>P: path and verdict
  Note over V,W: No network request after the page has loaded
```

## The snapshot

One JSON object with the four lists the Traefik API serves, each as the raw
array of its endpoint:

| key | endpoint |
|---|---|
| `routers` | `/api/http/routers` |
| `entrypoints` | `/api/entrypoints` |
| `middlewares` | `/api/http/middlewares` |
| `services` | `/api/http/services` |

Paginated lists are concatenated into one array (`per_page=1000`).
The snapshot also carries `publicEntrypoints`, graefik's own
`GRAEFIK_PUBLIC_ENTRYPOINTS` setting, which is not Traefik data.
`graefik export-snapshot` writes the file.

What follows from it:

- **Pass the text through; never parse it in JavaScript.** Traefik reports
  internal routers' priority as `9223372036854775806` (MaxInt64−1). `JSON.parse`
  followed by `JSON.stringify` rounds it to `9223372036854776000`, and Go
  rejects it as an int64 overflow. `jq` 1.8 keeps the number intact; older
  versions may not.
- **Raw API data contains secrets.** Middleware configuration includes basicAuth
  users, header values and the like. The adapter's field allowlist drops them
  before the graph is built, and the secret in the test fixture did not appear
  in the output. The visitor's file or clipboard still holds them, so a
  snapshot export writes only the allowlisted fields.

## Security boundaries

```mermaid
flowchart LR
  input["Loaded JSON<br/>untrusted"] --> caps["size caps<br/>(snapshot, trace URL)"]
  caps --> decode["decode with allowlist<br/>(secrets dropped)"]
  decode --> core["pure core<br/>(no I/O)"]
  core --> json["JSON out"]
  json --> text["UI renders as textContent only"]
  text --> dom["page"]
  csp["page CSP:<br/>script-src self and wasm-unsafe-eval<br/>connect-src self<br/>default-src none"] -. "no other host reachable" .- dom
```

- A loaded snapshot is untrusted input, like the Traefik API today. The UI's
  rule stays: Traefik strings only ever go into `textContent`.
- The URL length cap (2048) lives in `trace`, and the snapshot is capped at
  16 MiB.
- The page's CSP needs `'wasm-unsafe-eval'` in `script-src`: without it the page
  does not load (verified). That allows compiling Wasm, not `eval()` of strings.
  It also needs `script-src 'self'` for the loader scripts and `connect-src
  'self'` for the `.wasm` file.
- A loaded snapshot is processed in the tab. With `connect-src 'self'` the page
  cannot send it elsewhere; a browser test asserts that loading a snapshot
  makes no network request.

## Website integration

- The demo lives on **its own page** (`demo.html`) with its own CSP, set by a
  meta element because Pages sends no headers. The start page's policy (a
  script hash only) is untouched; only the demo needs `'wasm-unsafe-eval'`.
- The page is made by `scripts/build-demo-page.mjs` from the UI's own
  `index.html`, so the markup exists once. A `<meta name="graefik-wasm">`
  switches the UI to the module, a `<meta name="graefik-sample">` names the
  sample snapshot (`website/demo/sample.json`) it shows at once.
- **"Load JSON" is in a demo bar outside the app**, drawn like a browser's tab
  strip, so it is not mistaken for a feature of the product. A caption says this
  is the full application in WebAssembly on a stub of Traefik's API. Load JSON
  opens the snapshot dialog of the UI (its own Snapshot button is hidden
  there); Restore sample data reloads the page; the repository link opens in a
  new tab, since the start page's policy blocks navigating its frame.
- The start page's script replaces the hero screenshot with a frame of the demo
  when `WebAssembly` exists and the screen is at least 48rem wide. Phones and
  visitors without JavaScript or WebAssembly keep the screenshot; the caption
  under it links to the demo full screen either way.
- Until clicked, a cover over the frame ("Click to use the live demo") leaves
  the wheel and touches to the page: the app zooms on them, and the frame fills
  most of the screen, so scrolling past would otherwise zoom the graph.
- Outside the frame the start page says what it is: the eyebrow ("try it live
  below"), a "Try the live demo" button, a "Demo" item in the navigation, and
  the caption ("The real Graefik runs in your browser too, compiled to
  WebAssembly …"). The README links to the live demo, the demo bar to the
  repository.
- The site and the demo keep one theme. Both store it under `graefik-theme` on
  the same origin, so they start alike, and each follows the other's changes
  through the `storage` event (the site has light and dark, the app also
  system, which the site shows as the system's theme).

```mermaid
flowchart LR
  readme["README on GitHub"] -- "link" --> demo
  index["Start page<br/>CSP: script hash only"] -- "embeds (frame)" --> demo
  demo["Demo page<br/>CSP: self, wasm-unsafe-eval<br/>demo bar + graefik UI"]
  demo -- "link" --> repo["Repository"]
  index -- "fallback: screenshot<br/>(no JavaScript or Wasm)" --> shot["hero screenshot"]
```

## Build and deploy

```mermaid
flowchart LR
  push["push to main<br/>(touching the demo or website)"] --> build
  subgraph build["pages workflow, build job (contents: read)"]
    direction TB
    ts["compile the UI<br/>(npm run build)"] --> assemble
    wasm["go build, js and wasm<br/>-ldflags -s -w"] --> assemble
    exec["wasm_exec.js from the same Go toolchain"] --> assemble
    data["sample snapshot"] --> assemble
    assemble["scripts/build-website.sh"]
  end
  build --> deploy["deploy job<br/>(pages: write, id-token: write)"]
```

The workflow now needs Go and Node (actions pinned to SHAs, as before).
`wasm_exec.js` must come from the toolchain that built the module.
`npm run test:website` builds the same site and tests it in Chromium;
`npm run test:wasm` tests the UI against the module without the site.

## Measurements

Prototype, Go 1.27.5 and TinyGo 0.45.0, same code, `-s -w` or `-no-debug`:

| build | raw | gzip | brotli |
|---|---|---|---|
| Go, as prototyped (pulls in `net/http`) | 8.8 MB | 2.4 MB | 1.8 MB |
| Go, core and `encoding/json` only | 6.8 MB | 1.8 MB | 1.3 MB |
| TinyGo | 2.4 MB | 0.86 MB | 0.63 MB |

GitHub Pages serves gzip. Run time on a snapshot of the e2e fixture (22
routers) was 5 to 8 ms per call, and about 290 to 305 ms for 1,080 routers
(395 kB), with Go and TinyGo alike. On localhost the graph was drawn about
0.2 s after loading. The output of both builds was byte-identical to native Go
on the fixture.

The pure packages compile for `js/wasm` unchanged, and the test suites of
`internal/graph`, `internal/rule` and `internal/trace` pass under Wasm in Node.
The runner needs a small environment (`env -i`): with a large one it stops with
"total length of command line and environment variables exceeds limit".

## Open points

- **TinyGo and deep recursion.** `internal/rule`'s tests fail under TinyGo
  (`memory access out of bounds`) on the fuzz seed with 5,000 nested
  parentheses. TinyGo's Wasm stack is fixed and small, while Go grows its
  stack as needed, so a crafted rule could take the module down. Whether a
  larger `-stack-size` or a nesting limit in `rule` fixes it was not
  determined. Standard Go is unaffected.
- **Go or TinyGo.** The demo uses standard Go (about 1.9 MB gzipped). TinyGo is
  about half that size, but the point above must be settled first (#64).
