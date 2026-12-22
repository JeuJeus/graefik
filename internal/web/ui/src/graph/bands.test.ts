import assert from "node:assert/strict";
import { test } from "node:test";

import type { GraphJSON } from "../model/graph.ts";
import { modelOf } from "../model/model.ts";
import { bandsOf } from "./bands.ts";
import type { PlacedRow } from "./columns.ts";

const graph: GraphJSON = { nodes: [{ id: "entrypoint:web", kind: "entrypoint", name: "web", zone: "public" }], edges: [] };

const rowsOf = (count: number): readonly PlacedRow[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `row${String(i)}`,
    row: { router: `router:r${String(i)}`, entryPoint: "entrypoint:web", depth: 0 },
    box: { x: 241, y: i * 32, width: 340, height: 26 },
  }));

// Thousands of routers are common, and the Traefik API allows far more: the data must not decide how long the page is stuck.
test("a zone with tens of thousands of rows gets its band within a second", () => {
  const start = performance.now();
  const bands = bandsOf(modelOf(graph), rowsOf(40_000));

  assert.equal(bands.length, 1);
  assert.ok(performance.now() - start < 1000, "the band took a second or more");
});

// Spreading every row into Math.min throws once there are about a hundred thousand arguments.
test("a zone with a hundred thousand and more rows still gets its band", () => {
  const bands = bandsOf(modelOf(graph), rowsOf(200_000));

  assert.equal(bands.length, 1);
});
