// Serves the UI with the WebAssembly module for the browser tests of the
// snapshot source (npm run test:wasm): the binary's own page and security
// headers, plus what the module needs, which is 'wasm-unsafe-eval' and the
// module with its runtime. The page itself is the binary's index.html with
// the one meta tag that switches the UI to the module.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

const port = 4174;
const uiRoot = "internal/web/ui";
const wasmRoot = "_wasm";
const types = { ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".wasm": "application/wasm", ".html": "text/html; charset=utf-8" };
const csp =
  "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self'; connect-src 'self'; " +
  "object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const sampleTagFor = (sample) =>
  sample === undefined ? "" : `<meta name="graefik-sample" content="${sample === true ? "/sample.json" : sample}">`;
const moduleTags = '<meta name="graefik-wasm" content="/wasm/graefik.wasm"><script src="/wasm/wasm_exec.js"></script>';

const insideOf = (root, requested) => join(root, normalize(`/${requested}`));

const fileFor = (path) => {
  if (path === "/") return { file: join(uiRoot, "index.html"), page: true };
  if (path === "/with-sample") return { file: join(uiRoot, "index.html"), page: true, sample: true };
  if (path === "/sample.json") return { file: "internal/browser/testdata/snapshot.json" };
  if (path === "/with-missing-sample") return { file: join(uiRoot, "index.html"), page: true, sample: "/no-such-sample.json" };
  if (path.startsWith("/ui/")) return { file: insideOf(uiRoot, path.slice(4)) };
  if (path.startsWith("/wasm/")) return { file: insideOf(wasmRoot, path.slice(6)) };
  return undefined;
};

const serve = async (request, response) => {
  const found = fileFor(new URL(request.url ?? "/", "http://localhost").pathname);
  const content = found === undefined ? undefined : await readFile(found.file).catch(() => undefined);
  if (found === undefined || content === undefined) {
    response.writeHead(404).end("not found\n");
    return;
  }
  const body = found.page === true ? content.toString().replace("</head>", `${moduleTags}${sampleTagFor(found.sample)}</head>`) : content;
  response.writeHead(200, { "Content-Type": types[extname(found.file)] ?? "application/octet-stream", "Content-Security-Policy": csp, "Cache-Control": "no-store" });
  response.end(body);
};

createServer((request, response) => void serve(request, response)).listen(port, "127.0.0.1");
