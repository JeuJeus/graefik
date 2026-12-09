import assert from "node:assert/strict";
import { test } from "node:test";

import type { GraphJSON } from "./graph.ts";
import { scene } from "./scene.ts";

const chain: GraphJSON = {
  nodes: [
    { id: "entrypoint:web", kind: "entrypoint", name: "web" },
    { id: "router:app@docker", kind: "router", name: "app@docker", status: "enabled" },
    { id: "service:app@docker", kind: "service", name: "app@docker" },
  ],
  edges: [
    { from: "entrypoint:web", to: "router:app@docker" },
    { from: "router:app@docker", to: "service:app@docker" },
  ],
};

test("each node is drawn at its place in the layout, named for assistive technology", () => {
  const nodes = scene(chain).nodes.map(({ id, name, position }) => ({ id, name, position }));

  assert.deepEqual(nodes, [
    { id: "entrypoint:web", name: "web", position: { x: 0, y: 0 } },
    { id: "router:app@docker", name: "app@docker", position: { x: 240, y: 0 } },
    { id: "service:app@docker", name: "app@docker", position: { x: 480, y: 0 } },
  ]);
});

// Classes drive styling: kind for every node, status for routers only (a
// service keeps its kind colour), and only known values (defense in depth,
// the server already validates kinds and statuses).
test("a node is classed by kind and, for routers, by status, with known values only", () => {
  const classes = scene({
    nodes: [
      { id: "router:a", kind: "router", name: "a", status: "warning" },
      { id: "service:s", kind: "service", name: "s", status: "enabled" },
      { id: "x:y", kind: "x onerror=alert(1)", name: "y", status: "<b>" },
    ],
    edges: [],
  }).nodes.map((node) => node.classes);

  assert.deepEqual(classes, [["router", "warning"], ["service"], []]);
});

// Kind is shown by shape as well as colour, so it stays readable without colour.
test("the shape shows the kind: a tag for an entrypoint, a box for a router, a circle for a service", () => {
  const tags = scene(chain).nodes.map((node) => node.parts[0]?.tag);

  assert.deepEqual(tags, ["polygon", "rect", "circle"]);
});

// Names are Traefik's: text content, never markup or an attribute that could act.
test("the label below a node is its name, as text", () => {
  const labels = scene(chain).nodes.map((node) => node.parts.filter((part) => part.tag === "text"));

  assert.deepEqual(
    labels.map((parts) => parts.map(({ text, attributes }) => ({ text, below: Number(attributes.y) > 22 }))),
    [[{ text: "web", below: true }], [{ text: "app@docker", below: true }], [{ text: "app@docker", below: true }]],
  );
});

const endsOf = (path: string): readonly number[] => {
  const numbers = (path.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
  return [...numbers.slice(0, 2), ...numbers.slice(-2)];
};

test("an edge runs from the right side of its source to the left side of its target", () => {
  const ends = scene(chain).edges.map((edge) => endsOf(edge.path));

  assert.deepEqual(ends, [
    [22, 0, 218, 0],
    [262, 0, 458, 0],
  ]);
});

// Untrusted data: an edge to a node the graph does not list has nowhere to go.
test("an edge whose end is not a node of the graph is left out", () => {
  const edges = scene({ ...chain, edges: [...chain.edges, { from: "router:app@docker", to: "service:gone" }] }).edges;

  assert.equal(edges.length, 2);
});

// Fit shows the whole drawing: every shape and the labels below them. Text
// isn't measured in the pure core: a label counts as 8 px per character,
// so the service's "app@docker" reaches 40 px right of its centre at 480.
test("the bounds enclose every node with its label", () => {
  assert.deepEqual(scene(chain).bounds, { x: -22, y: -22, width: 542, height: 70 });
});

test("an empty graph has empty bounds", () => {
  assert.deepEqual(scene({ nodes: [], edges: [] }).bounds, { x: 0, y: 0, width: 0, height: 0 });
});
