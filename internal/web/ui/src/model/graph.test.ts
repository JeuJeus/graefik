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
      priorityIsRuleLength: true,
      tls: true,
    },
    { id: "service:s@file", kind: "service", name: "s@file", servers: ["http://10.0.0.1:80"] },
  ],
  edges: [{ from: "router:a@file", to: "service:s@file" }],
  middlewares: [
    { name: "auth@file", type: "basicauth", role: "login", status: "enabled" },
    { name: "lan-allow@file", type: "ipallowlist", role: "allow", sourceRanges: ["10.0.0.0/8"] },
    { name: "secure@file", type: "chain", role: "other", chain: ["auth@file"] },
  ],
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
  findings: [
    { check: "status", level: "error", node: "router:a@file", title: "Router disabled" },
    { check: "public-without-login", level: "note", node: "router:a@file", router: "a@file", hosts: ["a.example"], hostPatterns: ["^b"], anyHost: true, title: "t" },
  ],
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
  ["a node of a kind the server never sends", { nodes: [{ id: "middleware:a", kind: "middleware", name: "a" }], edges: [] }],
  ["a node without a name", { nodes: [{ id: "router:a", kind: "router" }], edges: [] }],
  ["a non-string status", { nodes: [{ id: "router:a", kind: "router", name: "a", status: 1 }], edges: [] }],
  ["errors that are not strings", { nodes: [{ id: "router:a", kind: "router", name: "a", errors: [1] }], edges: [] }],
  ["an edge without a target", { nodes: [], edges: [{ from: "router:a" }] }],
  ...invalidNodeFields([
    ["an address that is not a string", { address: 80 }],
    ["a zone that is not a string", { zone: true }],
    ["a zone the server never sends", { zone: "dmz" }],
    ["a zone source the server never sends", { zoneSource: "guessed" }],
    ["a status the server never sends", { status: "paused" }],
    ["hosts that are not strings", { hosts: [1] }],
    ["an any-host flag that is not a boolean", { anyHost: "yes" }],
    ["paths that are not a list", { paths: "/api" }],
    ["a way without a guard", { ways: [{ entryPoint: "web" }] }],
    ["a way of a guard the server never sends", { ways: [{ entryPoint: "web", guard: "open" }] }],
    ["an entrypoint-middleware count that is not a number", { entryPointMiddlewares: "1" }],
    ["a redirect mark that is not a boolean", { entryPointRedirect: 1 }],
    ["a rule-length mark that is not a boolean", { priorityIsRuleLength: "yes" }],
    ["a placeholder mark that is not a boolean", { placeholder: "yes" }],
    ["servers that are not strings", { servers: [1] }],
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
  ["a middleware whose status is not a string", { nodes: [], edges: [], middlewares: [{ name: "m", type: "chain", status: 1 }] }],
  ["a middleware whose source ranges are not strings", { nodes: [], edges: [], middlewares: [{ name: "m", type: "ipallowlist", sourceRanges: [1] }] }],
  ["a middleware whose chain is not a list", { nodes: [], edges: [], middlewares: [{ name: "m", type: "chain", chain: "auth" }] }],
  ["a finding whose router is not a string", { nodes: [], edges: [], findings: [{ level: "note", node: "x", title: "t", router: 1 }] }],
  ["a finding whose hosts are not strings", { nodes: [], edges: [], findings: [{ level: "note", node: "x", title: "t", hosts: [1] }] }],
  ["a finding whose any-host flag is not a boolean", { nodes: [], edges: [], findings: [{ level: "note", node: "x", title: "t", anyHost: "yes" }] }],
  ["a middleware of a role the server never sends", { nodes: [], edges: [], middlewares: [{ name: "m", type: "x", role: "firewall" }] }],
  ["a middleware of a status the server never sends", { nodes: [], edges: [], middlewares: [{ name: "m", type: "x", status: "paused" }] }],
  ["a finding of a check the server never sends", { nodes: [], edges: [], findings: [{ check: "made-up", level: "note", node: "x", title: "t" }] }],
  ["a finding of a level the server never sends", { nodes: [], edges: [], findings: [{ level: "critical", node: "x", title: "t" }] }],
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
