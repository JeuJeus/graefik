import { test } from "node:test";
import assert from "node:assert/strict";

import { toElements } from "./graph.ts";

test("a router becomes a node labelled with its name, classed by kind and status", () => {
  const elements = toElements({
    nodes: [{ id: "router:web@docker", kind: "router", name: "web@docker", status: "enabled" }],
    edges: [],
  });

  assert.deepEqual(elements, [
    {
      group: "nodes",
      data: { id: "router:web@docker", label: "web@docker", kind: "router", status: "enabled", middlewares: [], errors: [] },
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
      data: { id: "entrypoint:web->router:web@docker", source: "entrypoint:web", target: "router:web@docker" },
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
