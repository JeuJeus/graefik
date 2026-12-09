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
    {
      id: "entrypoint:web",
      kind: "entrypoint",
      name: "web",
      address: ":80",
      zone: "public",
      zoneSource: "configured",
      redirectTo: "websecure",
      middlewares: ["lan-allow@file"],
    },
    {
      id: "router:a@file",
      kind: "router",
      name: "a@file",
      status: "disabled",
      errors: ["no service"],
      middlewares: ["lan-allow@file", "auth@file"],
      entryPointMiddlewares: 1,
      hosts: ["a.example"],
      hostPatterns: ["^b"],
      anyHost: true,
      paths: ["/api"],
      pathPatterns: ["^/v1"],
      anyPath: true,
      ways: [{ entryPoint: "web", guard: "login" }],
      entryPointRedirect: true,
      ruleError: "unknown matcher",
    },
    { id: "service:s@file", kind: "service", name: "s@file" },
  ],
  edges: [{ from: "router:a@file", to: "service:s@file" }],
  middlewares: [{ name: "auth@file", type: "basicauth", role: "login" }],
  routerOrders: [{ entryPoint: "web", tls: true, routers: ["a@file"] }],
  findings: [{ check: "status", level: "error", node: "router:a@file", title: "Router disabled" }],
};

test("parseGraphJSON accepts the API's graph shape", () => {
  assert.deepEqual(parseGraphJSON(validGraph), validGraph);
});

// A router with one field of the wrong type, for each case.
const invalidNodeFields = (
  cases: readonly (readonly [string, Readonly<Record<string, unknown>>])[],
): readonly (readonly [string, unknown])[] =>
  cases.map(([description, field]) => [
    description,
    { nodes: [{ id: "router:a", kind: "router", name: "a", ...field }], edges: [] },
  ]);

// The UI must reject a wrong shape at the boundary instead of failing later.
const invalidGraphs = [
  ["an empty object", {}],
  ["null", null],
  ["nodes that are not a list", { nodes: null, edges: [] }],
  ["a node without a name", { nodes: [{ id: "router:a", kind: "router" }], edges: [] }],
  ["a non-string status", { nodes: [{ id: "router:a", kind: "router", name: "a", status: 1 }], edges: [] }],
  ["errors that are not strings", { nodes: [{ id: "router:a", kind: "router", name: "a", errors: [1] }], edges: [] }],
  ["an edge without a target", { nodes: [], edges: [{ from: "router:a" }] }],
  ...invalidNodeFields([
    ["an address that is not a string", { address: 80 }],
    ["a zone that is not a string", { zone: true }],
    ["hosts that are not strings", { hosts: [1] }],
    ["an any-host flag that is not a boolean", { anyHost: "yes" }],
    ["paths that are not a list", { paths: "/api" }],
    ["a way without a guard", { ways: [{ entryPoint: "web" }] }],
    ["an entrypoint-middleware count that is not a number", { entryPointMiddlewares: "1" }],
    ["a redirect mark that is not a boolean", { entryPointRedirect: 1 }],
    ["a rule error that is not a string", { ruleError: false }],
  ]),
  ["a middleware without a name", { nodes: [], edges: [], middlewares: [{ type: "basicauth", role: "login" }] }],
  ["a finding without a node", { nodes: [], edges: [], findings: [{ check: "status", level: "error", title: "t" }] }],
  ["a finding whose check is not a string", { nodes: [], edges: [], findings: [{ check: 1, level: "note", node: "x", title: "t" }] }],
  ["a router order whose routers are not strings", { nodes: [], edges: [], routerOrders: [{ entryPoint: "web", routers: [1] }] }],
] as const;

invalidGraphs.forEach(([description, value]) => {
  test(`parseGraphJSON rejects ${description}`, () => {
    assert.equal(parseGraphJSON(value), undefined);
  });
});
