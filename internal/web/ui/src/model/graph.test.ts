import { test } from "node:test";
import assert from "node:assert/strict";

import { parseGraphJSON } from "./graph.ts";

const validGraph = {
  nodes: [
    {
      id: "entrypoint:web",
      kind: "entrypoint",
      name: "web",
      address: ":80",
      zone: "public",
      zoneSource: "configured",
      redirectTo: "entrypoint:websecure",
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
      ways: [{ entryPoint: "entrypoint:web", guard: "login" }],
      entryPointRedirect: true,
      ruleError: "unknown matcher",
      rule: "Hots(`a.example`)",
      effectiveHosts: { hosts: ["a.example"], hostPatterns: ["^b"], anyHost: true },
      priority: "9223372036854775806",
      tls: true,
    },
    { id: "service:s@file", kind: "service", name: "s@file" },
  ],
  edges: [{ from: "router:a@file", to: "service:s@file" }],
  middlewares: [{ name: "auth@file", type: "basicauth", role: "login" }],
  routerOrders: [
    {
      entryPoint: "web",
      tls: true,
      routers: ["a@file", "b@file", "c@docker"],
      ties: [{ first: "a@file", second: "b@file" }],
      precedenceTies: [{ first: "b@file", second: "c@docker" }],
    },
  ],
  childOrders: [{ parent: "a@file", routers: ["b@file"], ties: [{ first: "b@file", second: "c@file" }] }],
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
    ["a placeholder mark that is not a boolean", { placeholder: "yes" }],
    ["a rule error that is not a string", { ruleError: false }],
    ["a rule that is not a string", { rule: 1 }],
    ["a TLS flag that is not a boolean", { tls: "yes" }],
    ["effective hosts that are not strings", { effectiveHosts: { hosts: [1] } }],
    ["effective hosts that are a list", { effectiveHosts: ["a.example"] }],
    // Near MaxInt64 a JSON number would lose precision.
    ["a priority that is a number, not a string", { priority: 1000 }],
    ["a priority that is not a whole number", { priority: "9e18 or so" }],
  ]),
  ["a middleware without a name", { nodes: [], edges: [], middlewares: [{ type: "basicauth", role: "login" }] }],
  ["a finding without a node", { nodes: [], edges: [], findings: [{ check: "status", level: "error", title: "t" }] }],
  ["a finding whose check is not a string", { nodes: [], edges: [], findings: [{ check: 1, level: "note", node: "x", title: "t" }] }],
  ["a router order with a tie missing its second router", { nodes: [], edges: [], routerOrders: [{ entryPoint: "entrypoint:web", routers: [], ties: [{ first: "a" }] }] }],
  ["a router order whose precedence ties are not a list", { nodes: [], edges: [], routerOrders: [{ entryPoint: "entrypoint:web", routers: [], precedenceTies: {} }] }],
  ["a child order without its parent", { nodes: [], edges: [], childOrders: [{ routers: ["a"] }] }],
  ["a router order whose routers are not strings", { nodes: [], edges: [], routerOrders: [{ entryPoint: "entrypoint:web", routers: [1] }] }],
] as const;

invalidGraphs.forEach(([description, value]) => {
  test(`parseGraphJSON rejects ${description}`, () => {
    assert.equal(parseGraphJSON(value), undefined);
  });
});
