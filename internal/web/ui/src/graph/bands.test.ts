import assert from "node:assert/strict";
import { test } from "node:test";

import type { GraphJSON, NodeJSON, ZoneJSON } from "../model/graph.ts";
import { modelOf } from "../model/model.ts";
import { bandsOf } from "./bands.ts";
import type { PlacedRow } from "./placed.ts";
import { scene } from "./scene.ts";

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

const zoned = (zone: ZoneJSON, name: string, routers: readonly string[]): GraphJSON => ({
  nodes: [
    { id: `entrypoint:${name}`, kind: "entrypoint", name, zone },
    ...routers.map((router): NodeJSON => ({ id: `router:${router}`, kind: "router", name: router, status: "enabled" })),
  ],
  edges: routers.map((router) => ({ from: `entrypoint:${name}`, to: `router:${router}` })),
  routerOrders: [{ entryPoint: `entrypoint:${name}`, routers: routers.map((router) => `router:${router}`) }],
});

const merged = (graphs: readonly GraphJSON[]): GraphJSON => ({
  nodes: graphs.flatMap((graph) => graph.nodes),
  edges: graphs.flatMap((graph) => graph.edges),
  routerOrders: graphs.flatMap((graph) => graph.routerOrders ?? []),
});

test("the rows of each zone sit on a band that names it", () => {
  const drawn = scene(modelOf(merged([zoned("public", "web", ["a", "b", "c"]), zoned("lan", "private", ["d", "e", "f"])])));

  const bands = drawn.bands.map((band) => ({ classes: band.classes, label: band.parts.flatMap((part) => part.text ?? []) }));
  assert.deepEqual(bands, [
    { classes: ["zone-public"], label: ["Internet"] },
    { classes: ["zone-lan"], label: ["LAN"] },
  ]);
  const [first, second] = drawn.bands;
  const rowBoxes = (names: readonly string[]) => drawn.nodes.filter((node) => names.includes(node.name)).map((node) => node.box);
  assert.ok(first && second);
  assert.ok(rowBoxes(["a", "b", "c"]).every((box) => box.y >= first.box.y && box.y + box.height <= first.box.y + first.box.height), "Internet rows inside their band");
  assert.ok(rowBoxes(["d", "e", "f"]).every((box) => box.y >= second.box.y && box.y + box.height <= second.box.y + second.box.height), "LAN rows inside theirs");
  assert.ok(first.box.y + first.box.height <= second.box.y, "bands do not overlap");
});

// The label is plain text in the band's top left corner, above the line into the first row.
test("every band is as wide, leaves room for its label and keeps clear of the entrypoint boxes, and the label is not rotated", () => {
  const drawn = scene(modelOf(merged([zoned("public", "web", ["a", "b", "c"]), zoned("lan", "private", ["d", "e", "f"]), zoned("unknown", "metrics", ["g", "h", "i"])])));
  const entryPointsRight = Math.max(...drawn.nodes.filter((node) => node.classes.includes("entrypoint")).map((node) => node.box.x + node.box.width));

  assert.equal(drawn.bands.length, 3);
  assert.equal(new Set(drawn.bands.map((band) => `${String(band.box.x)}:${String(band.box.width)}`)).size, 1, "all bands start and end alike");
  assert.ok(drawn.bands.every((band) => band.box.x > entryPointsRight), "no band reaches under an entrypoint box");
  assert.ok(drawn.bands.every((band) => band.box.x < (drawn.nodes.find((node) => node.name === "a")?.box.x ?? 0) - "Internet".length * 5.5 - 12), "room for the longest label");
  assert.ok(drawn.bands.every((band) => band.parts.every((part) => part.attributes.transform === undefined)), "no part is rotated");
});
