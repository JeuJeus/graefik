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

// Each change needs its anchor in the UI's page exactly once: a missing one
// would otherwise drop the policy or the module without a word.
const insert = (page, [anchor, replacement]) => {
  if (page.split(anchor).length !== 2) throw new Error(`build-demo-page.mjs: ${anchor} must occur exactly once in ${uiIndex}`);
  return page.replace(anchor, replacement);
};

const page = [
  ["<title>Graefik</title>", "<title>Graefik demo</title>"],
  ['<meta charset="utf-8">', `<meta charset="utf-8">\n${policy}`],
  // The demo is a page of the website, not an app of its own: the site has no manifest to link.
  ['  <link rel="manifest" href="/ui/manifest.webmanifest" crossorigin="use-credentials">\n', ""],
  ["</head>", `${head}\n</head>`],
  ["<body>", `<body>\n${readFileSync(barFile, "utf8")}`],
].reduce(insert, readFileSync(uiIndex, "utf8"));
writeFileSync(out, page);
