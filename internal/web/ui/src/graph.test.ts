import { test } from "node:test";
import assert from "node:assert/strict";

import { parseGraphJSON, problems, toElements } from "./graph.ts";

test("a router becomes a node labelled with its name, classed by kind and status", () => {
  const elements = toElements({
    nodes: [{ id: "router:web@docker", kind: "router", name: "web@docker", status: "enabled" }],
    edges: [],
  });

  assert.deepEqual(elements, [
    {
      group: "nodes",
      data: { id: "router:web@docker", label: "web@docker" },
      classes: ["router", "enabled"],
    },
  ]);
});

test("an edge connects its nodes in traffic direction", () => {
  const elements = toElements({
    nodes: [],
    edges: [{ from: "entrypoint:web", to: "router:web@docker" }],
  });

  assert.deepEqual(elements, [
    {
      group: "edges",
      data: { id: 'edge:["entrypoint:web","router:web@docker"]', source: "entrypoint:web", target: "router:web@docker" },
    },
  ]);
});

// Classes drive styling; only known values may become one (defense in depth,
// the server already validates statuses).
test("classes contain only known kinds and statuses", () => {
  const elements = toElements({
    nodes: [
      { id: "service:svc@docker", kind: "service", name: "svc@docker" },
      { id: "x:y", kind: "x onerror=alert(1)", name: "y", status: "<b>" },
    ],
    edges: [],
  });

  const classes = elements.flatMap((e) => (e.group === "nodes" ? [e.classes] : []));
  assert.deepEqual(classes, [["service"], []]);
});

// Colour shows the kind; only routers are coloured by status, so a service
// with a status must keep its service colour.
test("a service with a status is classed by kind only", () => {
  const elements = toElements({
    nodes: [{ id: "service:svc@docker", kind: "service", name: "svc@docker", status: "enabled" }],
    edges: [],
  });

  const classes = elements.flatMap((e) => (e.group === "nodes" ? [e.classes] : []));
  assert.deepEqual(classes, [["service"]]);
});

test("problems lists routers that are not enabled, with Traefik's errors", () => {
  const graph = {
    nodes: [
      { id: "router:ok@file", kind: "router", name: "ok@file", status: "enabled" },
      { id: "router:broken@file", kind: "router", name: "broken@file", status: "disabled", errors: ["no service"] },
      { id: "router:odd@file", kind: "router", name: "odd@file", status: "warning", errors: ["cycle"] },
      { id: "service:svc@file", kind: "service", name: "svc@file" },
    ],
    edges: [],
  };

  assert.deepEqual(problems(graph), [
    { router: "broken@file", status: "disabled", errors: ["no service"] },
    { router: "odd@file", status: "warning", errors: ["cycle"] },
  ]);
});

// Names come from Traefik labels: "->" in a name must not let one edge's id
// collide with another edge or a node (Cytoscape silently drops duplicates).
test("element ids stay unique even when names contain the edge separator", () => {
  const elements = toElements({
    nodes: [{ id: "router:r->service:s", kind: "router", name: "r->service:s" }],
    edges: [
      { from: "router:x->service:y", to: "service:z" },
      { from: "router:x", to: "service:y->service:z" },
      { from: "router:r", to: "service:s" },
    ],
  });

  const ids = elements.map((e) => e.data.id);
  assert.equal(new Set(ids).size, ids.length, `duplicate ids: ${ids.join(", ")}`);
});

const validGraph = {
  nodes: [
    { id: "router:a@file", kind: "router", name: "a@file", status: "disabled", errors: ["no service"] },
    { id: "service:s@file", kind: "service", name: "s@file" },
  ],
  edges: [{ from: "router:a@file", to: "service:s@file" }],
};

test("parseGraphJSON accepts the API's graph shape", () => {
  assert.deepEqual(parseGraphJSON(validGraph), validGraph);
});

// The UI must reject a wrong shape at the boundary instead of failing later.
const invalidGraphs = [
  ["an empty object", {}],
  ["null", null],
  ["nodes that are not a list", { nodes: null, edges: [] }],
  ["a node without a name", { nodes: [{ id: "router:a", kind: "router" }], edges: [] }],
  ["a non-string status", { nodes: [{ id: "router:a", kind: "router", name: "a", status: 1 }], edges: [] }],
  ["errors that are not strings", { nodes: [{ id: "router:a", kind: "router", name: "a", errors: [1] }], edges: [] }],
  ["an edge without a target", { nodes: [], edges: [{ from: "router:a" }] }],
] as const;

invalidGraphs.forEach(([description, value]) => {
  test(`parseGraphJSON rejects ${description}`, () => {
    assert.equal(parseGraphJSON(value), undefined);
  });
});
