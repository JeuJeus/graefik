import assert from "node:assert/strict";
import { test } from "node:test";

import type { GraphJSON, NodeJSON, ZoneJSON } from "../model/graph.ts";
import { modelOf } from "../model/model.ts";
import { isRuleLength, type Lane, lanes, priorityLabel, routeNotes } from "./lanes.ts";

const entrypoint = (name: string, zone: ZoneJSON): NodeJSON => ({ id: `entrypoint:${name}`, kind: "entrypoint", name, zone });

const router = (name: string, fields: Partial<NodeJSON> = {}): NodeJSON => ({
  id: `router:${name}`,
  kind: "router",
  name,
  status: "enabled",
  ...fields,
});

const graph: GraphJSON = {
  nodes: [
    entrypoint("lan", "lan"),
    entrypoint("web", "public"),
    router("a", { priority: "20" }),
    router("b", { priority: "20" }),
    router("secure", { tls: true }),
    router("parent"),
    router("x"),
    router("y"),
    router("inside"),
  ],
  edges: [
    ...["a", "b", "secure", "parent"].map((name) => ({ from: "entrypoint:web", to: `router:${name}` })),
    { from: "entrypoint:lan", to: "router:inside" },
    { from: "router:parent", to: "router:x" },
    { from: "router:parent", to: "router:y" },
  ],
  routerOrders: [
    { entryPoint: "entrypoint:lan", routers: ["router:inside"] },
    { entryPoint: "entrypoint:web", routers: ["router:a", "router:b", "router:parent"], ties: [{ first: "router:a", second: "router:b" }] },
    { entryPoint: "entrypoint:web", tls: true, routers: ["router:secure"] },
  ],
  childOrders: [{ parent: "router:parent", routers: ["router:x", "router:y"], precedenceTies: [{ first: "router:x", second: "router:y" }] }],
};

// Entrypoint, then each router as "name/depth".
const outline = (all: readonly Lane[]): readonly string[] =>
  all.map((lane) => `${lane.entryPoint.name}: ${lane.routes.map((route) => `${route.router.name}/${String(route.row.depth)}`).join(" ")}`);

// One list per entrypoint, as the graph's column: plain, then TLS, children under their parent.
test("lanes list each entrypoint's routers in the order Traefik tries them", () => {
  assert.deepEqual(outline(lanes(modelOf(graph))), ["web: a/0 b/0 parent/0 x/1 y/1 secure/0", "lan: inside/0"]);
});

test("a route names the routers it ties with: undefined order, or only provider precedence", () => {
  const routes = lanes(modelOf(graph)).flatMap((lane) => lane.routes);

  assert.deepEqual(
    routes.map((route) => `${route.router.name}: ${route.tiedWith.join(",")} | ${route.precedenceWith.join(",")}`),
    ["a: b | ", "b: a | ", "parent:  | ", "x:  | y", "y:  | x", "secure:  | ", "inside:  | "],
  );
});

test("a route's notes say TLS and which routers it ties with, and how", () => {
  const notes = lanes(modelOf(graph))
    .flatMap((lane) => lane.routes)
    .filter((route) => ["a", "x", "secure"].includes(route.router.name))
    .map(routeNotes);

  assert.deepEqual(notes, [
    ["same priority as b: which Traefik tries first is undefined"],
    ["order against y only by the assumed providers.precedence"],
    ["TLS"],
  ]);
});

// A redirecting entrypoint has no routers of its own, but its lane says where everything goes.
test("an entrypoint that redirects has a lane naming its target, after those with routers", () => {
  const redirecting: GraphJSON = { ...graph, nodes: [{ ...entrypoint("plain", "public"), redirectTo: "entrypoint:web" }, ...graph.nodes] };

  const redirected = lanes(modelOf(redirecting)).find((lane) => lane.entryPoint.name === "plain");

  assert.deepEqual([redirected?.redirectsTo, redirected?.routes.length, lanes(modelOf(redirecting)).map((lane) => lane.entryPoint.name)], ["web", 0, ["web", "lan", "plain"]]);
});

test("a priority too long for its column is written as an expression", () => {
  assert.equal(priorityLabel("1000"), "1000");
  assert.equal(priorityLabel("100000"), "100000");
  // Traefik's own routers sit just below MaxInt64, told apart by the offset.
  assert.equal(priorityLabel("9223372036854775807"), "2⁶³−1");
  assert.equal(priorityLabel("9223372036854775806"), "2⁶³−2");
  assert.equal(priorityLabel("1234567"), "≈1.2×10⁶");
  // Two digits, so that priorities someone chose apart stay apart.
  assert.equal(priorityLabel("1000000"), "≈1×10⁶");
  assert.equal(priorityLabel("1400000"), "≈1.4×10⁶");
  // The highest priority Traefik lets a user set.
  assert.equal(priorityLabel("9223372036854774807"), "2⁶³−1001");
  assert.equal(priorityLabel("9000000000000000000"), "≈9×10¹⁸");
  assert.equal(priorityLabel("-1234567"), "≈-1.2×10⁶");
});

// Traefik's default priority is len(rule) in Go: bytes, not characters.
test("a priority equal to its rule's length in bytes is the rule length", () => {
  assert.equal(isRuleLength(router("a", { rule: "Host(`a.test`)", priority: "14" })), true);
  assert.equal(isRuleLength(router("a", { rule: "Host(`ä.test`)", priority: "15" })), true);
  assert.equal(isRuleLength(router("a", { rule: "Host(`ä.test`)", priority: "14" })), false);
  assert.equal(isRuleLength(router("a", { rule: "Host(`a.test`)", priority: "1000" })), false);
  assert.equal(isRuleLength(router("a", { priority: "0" })), false);
  assert.equal(isRuleLength(router("a", { rule: "Host(`a.test`)" })), false);
});
