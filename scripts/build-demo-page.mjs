// Writes the demo page: the UI's own index.html with what the demo adds, so the
// markup is kept once. Pages sets no headers, so the policy is a meta element.
import { readFileSync, writeFileSync } from "node:fs";

const [uiIndex, barFile, out] = process.argv.slice(2);
if (out === undefined) throw new Error("usage: build-demo-page.mjs <ui index.html> <demo bar> <output>");

const csp =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self'; connect-src 'self'; " +
  "object-src 'none'; base-uri 'none'; form-action 'none'";
// First in the head: a meta policy only governs what comes after it.
const policy = `<meta http-equiv="Content-Security-Policy" content="${csp}">`;
const head =
  '<meta name="graefik-wasm" content="/wasm/graefik.wasm"><meta name="graefik-sample" content="/demo/sample.json">' +
  '<link rel="stylesheet" href="/demo.css"><script src="/wasm/wasm_exec.js"></script><script src="/demo.js" defer></script>';

const page = readFileSync(uiIndex, "utf8")
  .replace("<title>Graefik</title>", "<title>Graefik demo</title>")
  .replace('<meta charset="utf-8">', `<meta charset="utf-8">\n${policy}`)
  .replace("</head>", `${head}\n</head>`)
  .replace("<body>", `<body>\n${readFileSync(barFile, "utf8")}`);
writeFileSync(out, page);
