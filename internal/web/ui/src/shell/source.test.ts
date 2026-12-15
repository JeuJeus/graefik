import assert from "node:assert/strict";
import { test } from "node:test";

import { type WasmApi, wasmSource } from "./source.ts";

const answering = (status: number, body: string): WasmApi => ({
  graph: (snapshot) => ({ status, body: `graph of ${snapshot}` }),
  trace: (snapshot, entryPoint, url) => ({ status, body: `${snapshot}|${entryPoint}|${url}|${body}` }),
});

test("the Wasm source asks the module for the graph of the current snapshot", async () => {
  const source = wasmSource(answering(200, ""), () => "SNAP");

  assert.deepEqual(await source.graph(), { status: 200, body: "graph of SNAP" });
});

test("the Wasm source traces on the current snapshot, read when asked", async () => {
  const snapshots = ["first", "second"];
  const source = wasmSource(answering(200, "x"), () => snapshots.shift() ?? "");

  await source.graph();
  assert.deepEqual(await source.trace("web", "http://a.example/"), { status: 200, body: "second|web|http://a.example/|x" });
});
