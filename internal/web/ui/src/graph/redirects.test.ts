import assert from "node:assert/strict";
import { test } from "node:test";

import type { GraphJSON, NodeJSON } from "../model/graph.ts";
import { modelOf } from "../model/model.ts";
import { scene } from "./scene.ts";
import { chain, nodeOf, redirectAroundB, redirectOf, sidesOf, web, xsOf } from "./scene.test-helper.ts";

test("an entrypoint redirect is a labelled line between the two entrypoints", () => {
  const plain: NodeJSON = { ...web, id: "entrypoint:plain", name: "plain", redirectTo: "entrypoint:web" };
  const graph: GraphJSON = { ...chain, nodes: [plain, ...chain.nodes] };

  const redirects = scene(modelOf(graph)).edges.filter((edge) => edge.classes.includes("redirect"));

  assert.deepEqual(
    redirects.map((edge) => edge.label?.text),
    ["redirects"],
  );
});

// A line behind a box would hide where it ends: it goes round the boxes between.
test("an entrypoint redirect runs left of the entrypoint boxes between the two", () => {
  const between = sidesOf(nodeOf(redirectAroundB, "entrypoint:b"));
  const xs = xsOf(redirectOf(redirectAroundB).path);

  assert.ok(
    xs.every((x) => x <= between.left),
    `the line stays left of the box between, x: ${xs.join(" ")}`,
  );
});
