import assert from "node:assert/strict";
import { test } from "node:test";

import type { EdgeJSON, GraphJSON, NodeJSON, ZoneJSON } from "./graph.ts";
import { allRows, type Row, rowBlocks } from "./rows.ts";

const entrypoint = (name: string, zone: ZoneJSON): NodeJSON => ({ id: `entrypoint:${name}`, kind: "entrypoint", name, zone });
const router = (name: string, fields: Partial<NodeJSON> = {}): NodeJSON => ({
  id: `router:${name}`,
  kind: "router",
  name,
  status: "enabled",
  ...fields,
});
const edge = (from: string, to: string): EdgeJSON => ({ from, to });
const onEntryPoint = (entryPointName: string, routerNames: readonly string[]): readonly EdgeJSON[] =>
  routerNames.map((name) => edge(`entrypoint:${entryPointName}`, `router:${name}`));

// All rows, as the model holds them.
const rows = (graph: GraphJSON): readonly Row[] => allRows(rowBlocks(graph));

const row = (routerName: string, entryPointName: string | undefined, depth = 0): Row => ({
  router: `router:${routerName}`,
  entryPoint: entryPointName === undefined ? undefined : `entrypoint:${entryPointName}`,
  depth,
});

// Traefik tries the plain routers of an entrypoint in one order and the TLS
// ones in another; the column shows both as graefik lists them.
test("rows go by entrypoint, public before LAN before unknown, each in its plain then its TLS order", () => {
  const graph: GraphJSON = {
    nodes: [entrypoint("metrics", "unknown"), entrypoint("lan", "lan"), entrypoint("public", "public")].concat(
      ["a", "b", "c", "d"].map((name) => router(name)),
    ),
    edges: [...onEntryPoint("public", ["a", "b"]), ...onEntryPoint("lan", ["c"]), ...onEntryPoint("metrics", ["d"])],
    routerOrders: [
      { entryPoint: "entrypoint:lan", routers: ["router:c"] },
      { entryPoint: "entrypoint:metrics", routers: ["router:d"] },
      { entryPoint: "entrypoint:public", tls: true, routers: ["router:a"] },
      { entryPoint: "entrypoint:public", routers: ["router:b"] },
    ],
  };

  assert.deepEqual(rows(graph), [row("b", "public"), row("a", "public"), row("c", "lan"), row("d", "metrics")]);
});

// The redirect is drawn between the entrypoints instead.
test("the router Traefik generates for an entrypoint redirect gets no row", () => {
  const graph: GraphJSON = {
    nodes: [entrypoint("web", "public"), router("web-to-websecure@internal", { entryPointRedirect: true }), router("a")],
    edges: onEntryPoint("web", ["web-to-websecure@internal", "a"]),
    routerOrders: [{ entryPoint: "entrypoint:web", routers: ["router:web-to-websecure@internal", "router:a"] }],
  };

  assert.deepEqual(rows(graph), [row("a", "web")]);
});

test("a child's row follows its parent's on each of the parent's entrypoints, one level in", () => {
  const graph: GraphJSON = {
    nodes: [entrypoint("web", "public"), entrypoint("lan", "lan"), router("parent"), router("child"), router("other")],
    edges: [...onEntryPoint("web", ["parent", "other"]), ...onEntryPoint("lan", ["parent"]), edge("router:parent", "router:child")],
    routerOrders: [
      { entryPoint: "entrypoint:web", routers: ["router:parent", "router:other"] },
      { entryPoint: "entrypoint:lan", routers: ["router:parent"] },
    ],
  };

  assert.deepEqual(rows(graph), [
    row("parent", "web"),
    row("child", "web", 1),
    row("other", "web"),
    row("parent", "lan"),
    row("child", "lan", 1),
  ]);
});

// The parent's muxer tries its children by priority; those it leaves out
// (children with errors) still get a row, after the others.
test("a parent's children follow it in the order the parent tries them, left-out ones last", () => {
  const graph: GraphJSON = {
    nodes: [entrypoint("web", "public"), router("parent"), router("low"), router("broken", { status: "disabled" }), router("high")],
    edges: [...onEntryPoint("web", ["parent"]), ...["low", "broken", "high"].map((name) => edge("router:parent", `router:${name}`))],
    routerOrders: [{ entryPoint: "entrypoint:web", routers: ["router:parent"] }],
    childOrders: [{ parent: "router:parent", routers: ["router:high", "router:low"] }],
  };

  assert.deepEqual(rows(graph), [row("parent", "web"), row("high", "web", 1), row("low", "web", 1), row("broken", "web", 1)]);
});

// Traefik leaves disabled routers out of its orders; they still get a row.
test("routers an entrypoint's orders leave out come last in its column", () => {
  const graph: GraphJSON = {
    nodes: [entrypoint("web", "public"), router("broken", { status: "disabled" }), router("a")],
    edges: onEntryPoint("web", ["broken", "a"]),
    routerOrders: [{ entryPoint: "entrypoint:web", routers: ["router:a"] }],
  };

  assert.deepEqual(rows(graph), [row("a", "web"), row("broken", "web")]);
});

// Router data is untrusted: a loop of parents must not hang the page, and
// routers no entrypoint reaches are still shown.
test("routers in a loop of parents get a row each, after the entrypoints' rows", () => {
  const graph: GraphJSON = {
    nodes: [entrypoint("web", "public"), router("a"), router("x"), router("y")],
    edges: [...onEntryPoint("web", ["a"]), edge("router:x", "router:y"), edge("router:y", "router:x")],
    routerOrders: [{ entryPoint: "entrypoint:web", routers: ["router:a"] }],
  };

  assert.deepEqual(rows(graph), [row("a", "web"), row("x", undefined), row("y", undefined, 1)]);
});

const edgesBetween = (parents: readonly string[], children: readonly string[]): readonly EdgeJSON[] =>
  parents.flatMap((parent) => children.map((child) => edge(`router:${parent}`, `router:${child}`)));

// Each level's two routers are children of both routers above: following
// every path would double the rows per level.
test("a deep diamond of parents gives each router one row per column", () => {
  const levels = Array.from({ length: 40 }, (_, level) => [`l${String(level)}a`, `l${String(level)}b`] as const);
  const parentEdges = levels.slice(1).flatMap((pair, i) => edgesBetween(levels[i] ?? [], pair));
  const graph: GraphJSON = {
    nodes: [entrypoint("web", "public"), ...levels.flat().map((name) => router(name))],
    edges: [...onEntryPoint("web", levels[0] ?? []), ...parentEdges],
    routerOrders: [{ entryPoint: "entrypoint:web", routers: (levels[0] ?? []).map((name) => `router:${name}`) }],
  };

  assert.equal(rows(graph).length, 80);
});

// Rows are worked out on the page's main thread at every load.
test("thousands of routers get their rows within a second", () => {
  const names = Array.from({ length: 3000 }, (_, i) => `r${String(i)}`);
  const graph: GraphJSON = {
    nodes: [entrypoint("web", "public"), ...names.map((name) => router(name))],
    edges: onEntryPoint("web", names),
    routerOrders: [{ entryPoint: "entrypoint:web", routers: names }],
  };

  const start = performance.now();
  const placed = rows(graph);

  assert.equal(placed.length, 3000);
  assert.ok(performance.now() - start < 1000, "rows took a second or more");
});
