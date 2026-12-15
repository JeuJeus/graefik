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
  reloads the page.
- The start page frames the demo when the screen is at least 48rem wide and
  WebAssembly is available; otherwise it keeps the screenshot. A cover over
  the frame takes the wheel until clicked, since the app zooms on it.
- Site and demo share the stored theme (`graefik-theme`, same origin) and
  follow each other's changes through the `storage` event.

## Build and test

`scripts/build-website.sh` assembles the site, including the compiled UI, the
module and its `wasm_exec.js` (which must come from the same Go toolchain). The
pages workflow therefore needs Go and Node.

- `npm run test:website`: the assembled site in Chromium
- `npm run test:wasm`: the UI against the module, without the site

## Open point

The demo uses standard Go (about 1.9 MB gzipped). TinyGo would halve that but
overflowed its fixed stack on deeply nested rules; #64 decides.
