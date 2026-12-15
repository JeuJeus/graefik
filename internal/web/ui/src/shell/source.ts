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

/** Whether the answer is a success, as Response.ok for an HTTP one. */
export const isOk = (answer: Answer): boolean => answer.status >= 200 && answer.status < 300;
