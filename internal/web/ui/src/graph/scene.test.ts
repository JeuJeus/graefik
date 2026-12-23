import assert from "node:assert/strict";
import { test } from "node:test";

import type { GraphJSON, NodeJSON, StatusJSON, ZoneJSON } from "../model/graph.ts";
import { modelOf } from "../model/model.ts";
import { rowKey } from "../model/rows.ts";
import { scene } from "./scene.ts";
import { app, chain, nodeOf, redirectAroundB, redirectOf, sidesOf, web, xsOf } from "./scene.test-helper.ts";

test("entrypoints, router rows and services are drawn left to right, named for assistive technology", () => {
  const nodes = scene(modelOf(chain)).nodes.map(({ id, name, box }) => ({ id, name, x: box.x }));

  assert.deepEqual(
    nodes.map(({ id, name }) => ({ id, name })),
    [
      { id: "entrypoint:web", name: "web" },
      { id: "router:app@docker", name: "app@docker" },
      { id: "service:app@docker", name: "app@docker" },
    ],
  );
  const [entryPoint = 0, row = 0, service = 0] = nodes.map((node) => node.x);
  assert.ok(entryPoint < row && row < service, "x increases along the flow");
});

// Classes drive styling: kind for every node, a router's status unless it is
// simply enabled, an entrypoint's zone, and only known values (defense in depth: the
// server sends, and parseGraphJSON lets through, only the generated values; the casts
// forge others).
test("a node is classed by kind, a router by a status other than enabled, an entrypoint by zone, known values only", () => {
  const classes = scene(modelOf({
    nodes: [
      { id: "router:a", kind: "router", name: "a", status: "warning" },
      { id: "router:b", kind: "router", name: "b", status: "enabled" },
      { id: "service:s", kind: "service", name: "s", status: "disabled" },
      { id: "router:c", kind: "router", name: "c", status: "<b> onerror=alert(1)" as StatusJSON },
      { id: "entrypoint:e", kind: "entrypoint", name: "e", zone: "unknown" },
      { id: "entrypoint:f", kind: "entrypoint", name: "f", zone: "<i>" as ZoneJSON },
    ],
    edges: [],
  })).nodes.map((node) => node.classes);

  assert.deepEqual(classes, [
    ["entrypoint", "zone-unknown"],
    ["entrypoint"],
    ["router", "warning"],
    ["router"],
    ["router"],
    ["service", "unused"],
  ]);
});

// Keys tie what the panel selects to what the graph draws: a router is a
// row on each of its entrypoints, and a path is lit edge by edge.
test("each box has its own key, a router once per entrypoint, and each edge names the keys of its ends", () => {
  const plain: NodeJSON = { ...web, id: "entrypoint:plain", name: "plain", redirectTo: "entrypoint:web" };
  const secure: NodeJSON = { ...web, id: "entrypoint:secure", name: "secure" };
  const graph: GraphJSON = {
    nodes: [plain, secure, ...chain.nodes],
    edges: [{ from: "entrypoint:secure", to: "router:app@docker" }, ...chain.edges],
    routerOrders: [...(chain.routerOrders ?? []), { entryPoint: "entrypoint:secure", routers: ["router:app@docker"] }],
  };
  const [onPlain, onSecure, onWeb] = ["plain", "secure", "web"].map((name) => rowKey({ router: app.id, entryPoint: `entrypoint:${name}` }));
  const drawn = scene(modelOf(graph));

  assert.deepEqual(drawn.nodes.map((node) => node.key).toSorted(), [onSecure, onWeb, "entrypoint:plain", "entrypoint:secure", "entrypoint:web", "service:app@docker"].toSorted());
  assert.ok(onPlain !== undefined && !drawn.nodes.some((node) => node.key === onPlain));
  assert.deepEqual(drawn.edges.map((edge) => edge.ends).toSorted(), [
    ["entrypoint:plain", "entrypoint:web"],
    ["entrypoint:secure", onSecure],
    ["entrypoint:web", onWeb],
    [onSecure, "service:app@docker"],
    [onWeb, "service:app@docker"],
  ].toSorted());
});

// Fit shows the whole drawing: every box.
test("the bounds enclose every box", () => {
  const drawn = scene(modelOf(chain));
  const right = Math.max(...drawn.nodes.map((node) => sidesOf(node).right));

  assert.equal(drawn.bounds.x, 0);
  assert.equal(drawn.bounds.x + drawn.bounds.width, right);
});

// Fit must not cut off a line routed round boxes, nor its label.
test("the bounds enclose the gutter of a redirect routed round boxes", () => {
  const drawn = scene(modelOf(redirectAroundB));
  const xs = xsOf(redirectOf(redirectAroundB).path);
  const labelX = redirectOf(redirectAroundB).label?.position.x ?? 0;

  assert.ok(drawn.bounds.x < Math.min(...xs, labelX), `bounds start at ${String(drawn.bounds.x)}`);
});

// Fit must not cut off the "unused" written right of a service's box.
test("the bounds enclose the note beside an unused service", () => {
  const graph: GraphJSON = { ...chain, nodes: [...chain.nodes, { id: "service:old@file", kind: "service", name: "old@file" }] };
  const drawn = scene(modelOf(graph));
  const note = nodeOf(graph, "service:old@file").parts.find((part) => part.text === "unused");
  const noteStart = sidesOf(nodeOf(graph, "service:old@file")).left + Number(note?.attributes.x);
  const someOfTheNote = 25; // "unused" at 11px is wider

  assert.ok(drawn.bounds.x + drawn.bounds.width >= noteStart + someOfTheNote, `bounds end at ${String(drawn.bounds.x + drawn.bounds.width)}, the note starts at ${String(noteStart)}`);
});

test("an empty graph has empty bounds", () => {
  assert.deepEqual(scene(modelOf({ nodes: [], edges: [] })).bounds, { x: 0, y: 0, width: 0, height: 0 });
});
