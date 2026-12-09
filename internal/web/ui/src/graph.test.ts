import { test } from "node:test";
import assert from "node:assert/strict";

import { parseGraphJSON, problems } from "./graph.ts";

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
