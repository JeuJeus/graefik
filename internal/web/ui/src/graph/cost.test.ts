import assert from "node:assert/strict";
import { test } from "node:test";

import type { GraphJSON } from "../model/graph.ts";
import { modelOf } from "../model/model.ts";
import type { Columns, PlacedRow } from "./columns.ts";
import { costOf, layoutCost, type Link } from "./cost.ts";
import type { Box } from "./viewport.ts";

const link = (from: number, to: number): Link => ({ from, to });

test("two links that swap their order cross once", () => {
  assert.equal(costOf([[link(0, 10), link(10, 0)]]).crossings, 1);
});

test("links that keep their order, or share an end, do not cross", () => {
  const layer = [link(0, 0), link(10, 10), link(10, 20), link(20, 20), link(30, 20)];

  assert.equal(costOf([layer]).crossings, 0);
});

test("links of different layers never cross", () => {
  assert.equal(costOf([[link(0, 10)], [link(10, 0)]]).crossings, 0);
});

test("every pair of links that swap their order counts", () => {
  const reversed = [link(0, 30), link(10, 20), link(20, 10), link(30, 0)];

  assert.equal(costOf([reversed]).crossings, 6);
});

test("travel is how far the links run up or down, summed", () => {
  assert.equal(costOf([[link(0, 10), link(20, 5)], [link(7, 7)]]).travel, 25);
});

const box = (y: number): Box => ({ x: 0, y, width: 10, height: 10 });
const placedRow = (router: string, depth: number, y: number): PlacedRow => ({
  id: router,
  row: { router, entryPoint: "entrypoint:web", depth },
  box: box(y),
});

// A child is reached from its parent, not from the entrypoint; it has a service of its own.
test("a layout links each entrypoint to its root rows and each row to its services", () => {
  const graph: GraphJSON = {
    nodes: [],
    edges: [
      { from: "router:a", to: "router:a1" },
      { from: "router:a", to: "service:app" },
      { from: "router:a1", to: "service:app" },
    ],
  };
  const placed: Columns = {
    entryPoints: [{ id: "entrypoint:web", box: box(0) }],
    rows: [placedRow("router:a", 0, 20), placedRow("router:a1", 1, 40)],
    services: [{ id: "service:app", box: box(30) }],
  };

  assert.deepEqual(layoutCost(modelOf(graph), placed), { crossings: 0, travel: 20 + 10 + 10 });
});
