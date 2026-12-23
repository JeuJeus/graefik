import assert from "node:assert/strict";
import { test } from "node:test";

import type { GraphJSON, NodeJSON } from "../model/graph.ts";
import { modelOf } from "../model/model.ts";
import { scene } from "./scene.ts";
import { app, appService, chain, nodeOf, sidesOf, web } from "./scene.test-helper.ts";

const endsOf = (path: string): readonly number[] => {
  const numbers = (path.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
  return [...numbers.slice(0, 2), ...numbers.slice(-2)];
};

test("edges run from an entrypoint's right side to a row's left side, and from the row to its service", () => {
  const [entryPoint, row, service] = [web, app, appService].map((node) => sidesOf(nodeOf(chain, node.id)));
  assert.ok(entryPoint && row && service);

  assert.deepEqual(
    scene(modelOf(chain)).edges.map((edge) => endsOf(edge.path)),
    [
      [entryPoint.right, entryPoint.middle, row.left, row.middle],
      [row.right, row.middle, service.left, service.middle],
    ],
  );
});

const child: NodeJSON = { ...app, id: "router:child@docker", name: "child@docker" };

const parentAndChild: GraphJSON = {
  ...chain,
  nodes: [web, { ...app, paths: [] }, child, appService],
  edges: [
    { from: "entrypoint:web", to: app.id },
    { from: app.id, to: child.id },
    { from: child.id, to: appService.id },
  ],
};

// A child is reached through its parent, not from the entrypoint directly.
test("a child row hangs off its parent's row, not off the entrypoint", () => {
  const edges = scene(modelOf(parentAndChild)).edges.map((edge) => endsOf(edge.path));
  const [parentRow, childRow] = [app, child].map((node) => sidesOf(nodeOf(parentAndChild, node.id)));
  assert.ok(parentRow && childRow);

  const [startX = 0, , endX, endY] = edges[1] ?? [];
  assert.equal(edges.length, 3);
  assert.deepEqual([endX, endY], [childRow.left, childRow.middle], "second edge ends at the child");
  assert.ok(startX > parentRow.left && startX < childRow.left, "it leaves the parent from below");
});

test("a child's edge names its parent's row and its own", () => {
  const [parentRow, childRow] = [app, child].map((node) => nodeOf(parentAndChild, node.id).key);

  assert.ok(scene(modelOf(parentAndChild)).edges.some((edge) => edge.ends[0] === parentRow && edge.ends[1] === childRow));
});
