import assert from "node:assert/strict";
import { test } from "node:test";

import { exposure, type HostCard, wayText } from "./exposure.ts";
import type { GraphJSON, HostsJSON, NodeJSON, ZoneJSON } from "./graph.ts";
import { modelOf } from "./model.ts";

const entrypoint = (name: string, zone: ZoneJSON): NodeJSON => ({ id: `entrypoint:${name}`, kind: "entrypoint", name, zone });

const router = (name: string, fields: Partial<NodeJSON>): NodeJSON => ({
  id: `router:${name}`,
  kind: "router",
  name,
  status: "enabled",
  ...fields,
});

// Routers reached from their entrypoints, in that order.
const graphOf = (routers: readonly (readonly [NodeJSON, string])[]): GraphJSON => ({
  nodes: [entrypoint("web", "public"), entrypoint("lan", "lan"), ...routers.map(([node]) => node)],
  edges: routers.map(([node, on]) => ({ from: `entrypoint:${on}`, to: node.id })),
});

// Host, its risk, and each way in as "entrypoint paths".
const outline = (cards: readonly HostCard[]): readonly string[] =>
  cards.map(
    (card) =>
      `${card.host} [${card.risk ?? "-"}]: ${card.ways.map((way) => [way.entryPoint?.name ?? "?", ...way.paths].join(" ")).join(", ")}`,
  );

test("a router is listed under each host it matches, with the way in and its paths", () => {
  const app = router("app", { hosts: ["b.example", "a.example"], paths: ["/api"], ways: [{ entryPoint: "entrypoint:lan", guard: "none" }] });

  assert.deepEqual(outline(exposure(modelOf(graphOf([[app, "lan"]])))), ["a.example [-]: lan /api", "b.example [-]: lan /api"]);
});

test("a router without a host is listed under any host, without a path when it names none", () => {
  const app = router("app", { ways: [{ entryPoint: "entrypoint:lan", guard: "none" }] });

  assert.deepEqual(outline(exposure(modelOf(graphOf([[app, "lan"]])))), ["any host [-]: lan"]);
});

test("hosts come worst first, by the risk the graph shows, then by name", () => {
  const routers = [
    [router("plain", { hosts: ["a.example"], ways: [{ entryPoint: "entrypoint:lan", guard: "none" }] }), "lan"],
    [router("open", { hosts: ["z.example"], ways: [{ entryPoint: "entrypoint:web", guard: "none" }] }), "web"],
    [router("guarded", { hosts: ["m.example"], ways: [{ entryPoint: "entrypoint:web", guard: "login" }] }), "web"],
  ] as const;

  assert.deepEqual(
    exposure(modelOf(graphOf(routers))).map((card) => `${card.host} ${card.risk ?? "-"}`),
    ["z.example danger", "a.example -", "m.example -"],
  );
});

test("one host reached several ways lists each, its risk the worst of them", () => {
  const routers = [
    [router("inside", { hosts: ["a.example"], ways: [{ entryPoint: "entrypoint:lan", guard: "none" }] }), "lan"],
    [router("outside", { hosts: ["a.example"], paths: ["/x"], ways: [{ entryPoint: "entrypoint:web", guard: "none" }] }), "web"],
  ] as const;

  assert.deepEqual(outline(exposure(modelOf(graphOf(routers)))), ["a.example [danger]: web /x, lan"]);
});

// Traefik's own redirect router is drawn as the entrypoint's redirect, and a
// disabled router serves nothing: the findings list them, not the hosts.
test("Traefik's entrypoint redirect routers and disabled routers expose no host", () => {
  const routers = [
    [router("redirect", { entryPointRedirect: true, ways: [{ entryPoint: "entrypoint:web", guard: "redirect" }] }), "web"],
    [router("broken", { status: "disabled", hosts: ["broken.example"], ways: [{ entryPoint: "entrypoint:web", guard: "none" }] }), "web"],
  ] as const;

  assert.deepEqual(exposure(modelOf(graphOf(routers))), []);
});

// Go decides the ways in; a router without one on its row's entrypoint serves nothing there.
test("a router without a way in on its entrypoint exposes no host there", () => {
  const app = router("app", { hosts: ["a.example"], ways: [{ entryPoint: "entrypoint:web", guard: "none" }] });

  assert.deepEqual(exposure(modelOf(graphOf([[app, "lan"]]))), []);
});

// Traefik matches a child only after its parent: Go narrows the hosts.
const parentWithChild = (effectiveHosts: HostsJSON): GraphJSON => {
  const parent = router("parent", { hosts: ["p.example"], ways: [{ entryPoint: "entrypoint:lan", guard: "none" }] });
  const child = router("child", { hosts: ["c.example"], effectiveHosts, ways: [{ entryPoint: "entrypoint:lan", guard: "none" }] });
  const graph = graphOf([[parent, "lan"]]);
  return { ...graph, nodes: [...graph.nodes, child], edges: [...graph.edges, { from: parent.id, to: child.id }] };
};

test("a child router is listed under the hosts its parents let through", () => {
  assert.deepEqual(outline(exposure(modelOf(parentWithChild({ hosts: ["p.example"] })))), ["p.example [-]: lan, lan"]);
});

test("a child no request reaches is listed under no host", () => {
  assert.deepEqual(outline(exposure(modelOf(parentWithChild({})))), ["p.example [-]: lan"]);
});

test("a way in reads as the entrypoint's zone, name and port, then the paths", () => {
  const app = router("app", { hosts: ["a.example"], paths: ["/api", "/v2"], ways: [{ entryPoint: "entrypoint:web", guard: "none" }] });
  const graph = graphOf([[app, "web"]]);
  const web = { ...entrypoint("web", "public"), address: ":80" };

  const way = exposure(modelOf({ ...graph, nodes: graph.nodes.map((node) => (node.id === web.id ? web : node)) }))[0]?.ways[0];

  assert.equal(way === undefined ? undefined : wayText(way), "Internet, web :80 /api /v2");
});
