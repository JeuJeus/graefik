import assert from "node:assert/strict";
import { test } from "node:test";

import { nodeDetails } from "./details.ts";
import type { GraphJSON } from "./graph.ts";

const graph: GraphJSON = {
  nodes: [
    {
      id: "router:web@docker",
      kind: "router",
      name: "web@docker",
      status: "warning",
      middlewares: ["strip@file", "auth@file"],
      errors: ["something odd"],
    },
    { id: "service:app@docker", kind: "service", name: "app@docker" },
  ],
  edges: [],
};

test("details of a router show its name, kind, status, middlewares and errors", () => {
  assert.deepEqual(nodeDetails(graph, "router:web@docker"), {
    title: "web@docker",
    rows: [
      { term: "Kind", values: ["router"] },
      { term: "Status", values: ["warning"] },
      { term: "Middlewares", values: ["strip@file", "auth@file"] },
      { term: "Errors", values: ["something odd"] },
    ],
  });
});

// A service has no status, middlewares or errors: no empty rows for them.
test("details leave out what a node does not have", () => {
  assert.deepEqual(nodeDetails(graph, "service:app@docker"), {
    title: "app@docker",
    rows: [{ term: "Kind", values: ["service"] }],
  });
});

// Tapped edges have ids the graph has no node for: no details, the panel hides.
test("no details for an id that is not a node of the graph", () => {
  assert.equal(nodeDetails(graph, 'edge:["router:web@docker","service:app@docker"]'), undefined);
});
