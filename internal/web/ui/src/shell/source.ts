// Where the UI's two answers come from: the server's /api (HTTP) or the
// WebAssembly module (a snapshot loaded in the page). Both give the status and
// body the HTTP adapter would, so the panes cannot tell them apart.

/** What GET /api/graph or /api/trace answers: a status and a body text. */
export type Answer = { readonly status: number; readonly body: string };

export type Source = {
  readonly graph: () => Promise<Answer>;
  readonly trace: (entryPoint: string, url: string) => Promise<Answer>;
};

/** What the module binds to graefik in JavaScript (cmd/wasm). */
export type WasmApi = {
  readonly graph: (snapshot: string) => Answer;
  readonly trace: (snapshot: string, entryPoint: string, url: string) => Answer;
};

export const wasmSource = (api: WasmApi, snapshot: () => string): Source => ({
  graph: () => Promise.resolve(api.graph(snapshot())),
  trace: (entryPoint, url) => Promise.resolve(api.trace(snapshot(), entryPoint, url)),
});

const answerOf = async (response: Response): Promise<Answer> => ({ status: response.status, body: await response.text() });

export const httpSource: Source = {
  graph: () => fetch("/api/graph").then(answerOf),
  trace: (entryPoint, url) => fetch(`/api/trace?${new URLSearchParams({ entrypoint: entryPoint, url }).toString()}`).then(answerOf),
};

// fetchText rejects on any failure, an HTTP status included, so an error page
// never passes for a snapshot or a version.
export const fetchText = (url: string): Promise<string> =>
  fetch(url).then((response) => (response.ok ? response.text() : Promise.reject(new Error(`HTTP ${String(response.status)}`))));

// The 2xx class, Successful (RFC 9110, section 15.3), which Response.ok checks.
const firstSuccessful = 200;
const firstRedirection = 300;

/** Whether the answer is a success, as Response.ok for an HTTP one. */
export const isOk = (answer: Answer): boolean => answer.status >= firstSuccessful && answer.status < firstRedirection;

// wasm_exec.js, which the page loads before the UI, defines Go.
type GoRuntime = { readonly importObject: WebAssembly.Imports; readonly run: (instance: WebAssembly.Instance) => Promise<void> };
declare const Go: new () => GoRuntime;

const isWasmApi = (candidate: unknown): candidate is WasmApi =>
  typeof candidate === "object" &&
  candidate !== null &&
  typeof Reflect.get(candidate, "graph") === "function" &&
  typeof Reflect.get(candidate, "trace") === "function";

/** Starts the module at url; it binds graefik.graph and graefik.trace on the page. */
export const loadWasm = async (url: string): Promise<WasmApi> => {
  const go = new Go();
  const { instance } = await WebAssembly.instantiateStreaming(fetch(url), go.importObject);
  void go.run(instance); // runs for as long as the page lives
  const api: unknown = Reflect.get(globalThis, "graefik");
  return isWasmApi(api) ? api : Promise.reject(new Error("the module did not bind graefik"));
};
