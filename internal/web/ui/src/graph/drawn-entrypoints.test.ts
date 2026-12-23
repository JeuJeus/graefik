import assert from "node:assert/strict";
import { test } from "node:test";

import type { GraphJSON, NodeJSON } from "../model/graph.ts";
import { modelOf } from "../model/model.ts";
import { drawnEntryPoints } from "./drawn-entrypoints.ts";
import { scene } from "./scene.ts";
import { app } from "./scene.test-helper.ts";

// Drawn above the entrypoint it redirects to, "first" is not first by name.
test("the entrypoints are listed as the graph draws them, top to bottom", () => {
  const entryPoint = (name: string, fields: Partial<NodeJSON> = {}): NodeJSON => ({ id: `entrypoint:${name}`, kind: "entrypoint", name, zone: "public", ...fields });
  const graph: GraphJSON = {
    nodes: [entryPoint("a"), entryPoint("b"), entryPoint("first", { redirectTo: "entrypoint:b" }), app],
    edges: [{ from: "entrypoint:b", to: "router:app@docker" }],
  };
  const drawn = scene(modelOf(graph));
  const topOf = (id: string): number => drawn.nodes.find((node) => node.id === id)?.box.y ?? Number.NaN;

  const listed = drawnEntryPoints(modelOf(graph), drawn).map((node) => node.id);

  assert.deepEqual(listed, ["entrypoint:first", "entrypoint:b", "entrypoint:a"]);
  assert.deepEqual(listed, listed.toSorted((one, other) => topOf(one) - topOf(other)));
});
