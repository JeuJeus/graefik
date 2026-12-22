import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import type { EdgeJSON, GraphJSON, NodeJSON } from "../model/graph.ts";
import { modelOf } from "../model/model.ts";
import { columns } from "./columns.ts";
import type { Columns } from "./placed.ts";
import { layoutCost } from "./cost.ts";
import type { Box } from "./viewport.ts";

const entrypoint = (name: string, fields: Partial<NodeJSON> = {}): NodeJSON => ({
  id: `entrypoint:${name}`,
  kind: "entrypoint",
  name,
  zone: "public",
  ...fields,
});
const router = (name: string): NodeJSON => ({ id: `router:${name}`, kind: "router", name, status: "enabled" });
const service = (name: string): NodeJSON => ({ id: `service:${name}`, kind: "service", name });
const edge = (from: string, to: string): EdgeJSON => ({ from, to });

// web: a (with child a1), b; both a1 and b go to app; unused is no one's.
const graph: GraphJSON = {
  nodes: [entrypoint("web"), router("a"), router("a1"), router("b"), service("app"), service("unused")],
  edges: [
    edge("entrypoint:web", "router:a"),
    edge("entrypoint:web", "router:b"),
    edge("router:a", "router:a1"),
    edge("router:a1", "service:app"),
    edge("router:b", "service:app"),
  ],
  routerOrders: [{ entryPoint: "entrypoint:web", routers: ["router:a", "router:b"] }],
};

const boxOf = (placed: Columns, id: string): Box => {
  const found = [...placed.entryPoints, ...placed.rows, ...placed.services].find((item) => item.id === id);
  assert.ok(found, `no box for ${id}`);
  return found.box;
};

const rowBoxes = (placed: Columns): readonly Box[] => placed.rows.map((placedRow) => placedRow.box);

const centreY = (box: Box): number => box.y + box.height / 2;

test("router rows stack down the middle column, a child's indented under its parent", () => {
  const [a, a1, b] = rowBoxes(columns(modelOf(graph)));
  assert.ok(a && a1 && b);

  assert.deepEqual([a1.y - a.y, b.y - a1.y], [32, 32], "one row pitch apart");
  assert.ok(a1.x > a.x && a1.x + a1.width === a.x + a.width, "indented, right edges aligned");
  assert.equal(b.x, a.x);
});

test("traffic flows left to right: entrypoints, then router rows, then services", () => {
  const placed = columns(modelOf(graph));
  const [entryPoint, row, app] = [boxOf(placed, "entrypoint:web"), placed.rows[0]?.box, boxOf(placed, "service:app")];
  assert.ok(row);

  assert.ok(entryPoint.x + entryPoint.width < row.x && row.x + row.width < app.x);
});

test("an entrypoint is centred on its rows, a service on the rows that use it", () => {
  const placed = columns(modelOf(graph));
  const [a, a1, b] = rowBoxes(placed);
  assert.ok(a && a1 && b);

  assert.equal(centreY(boxOf(placed, "entrypoint:web")), centreY(a1));
  assert.equal(centreY(boxOf(placed, "service:app")), (centreY(a1) + centreY(b)) / 2);
});

test("a service no router uses goes below the rows", () => {
  const placed = columns(modelOf(graph));
  const lastRow = rowBoxes(placed).at(-1);
  assert.ok(lastRow);

  assert.ok(boxOf(placed, "service:unused").y >= lastRow.y + lastRow.height);
});

const overlaps = (boxes: readonly Box[]): boolean =>
  boxes.some((box, i) => boxes.slice(i + 1).some((other) => box.y < other.y + other.height && other.y < box.y + box.height));

// Two entrypoints whose rows lie side by side would want the same place.
test("entrypoints and services never overlap", () => {
  const names = ["a", "b", "c", "d"];
  const crowded: GraphJSON = {
    nodes: [entrypoint("one"), entrypoint("two"), ...names.map(router), ...names.map(service)],
    edges: names.flatMap((name, i) => [
      edge(`entrypoint:${i % 2 === 0 ? "one" : "two"}`, `router:${name}`),
      edge(`router:${name}`, `service:${name}`),
    ]),
  };

  const placed = columns(modelOf(crowded));

  assert.equal(overlaps(placed.entryPoints.map((item) => item.box)), false, "entrypoints overlap");
  assert.equal(overlaps(placed.services.map((item) => item.box)), false, "services overlap");
});

// An entrypoint that redirects everything has no rows of its own.
test("an entrypoint that only redirects sits above the entrypoint it redirects to", () => {
  const redirecting: GraphJSON = {
    ...graph,
    nodes: [entrypoint("plain", { redirectTo: "entrypoint:web" }), ...graph.nodes],
  };

  const placed = columns(modelOf(redirecting));
  const [plain, web] = [boxOf(placed, "entrypoint:plain"), boxOf(placed, "entrypoint:web")];

  assert.ok(plain.y + plain.height < web.y);
});

// A refresh with unchanged data must not move anything, whatever order the API lists it in.
test("the same graph in a different order gets the same layout", () => {
  const reordered: GraphJSON = { ...graph, nodes: graph.nodes.toReversed() };
  const byId = (placed: Columns): readonly (readonly [string, Box])[] =>
    [...placed.entryPoints, ...placed.rows, ...placed.services]
      .map((item) => [item.id, item.box] as const)
      .toSorted(([a], [b]) => a.localeCompare(b));

  assert.deepEqual(byId(columns(modelOf(reordered))), byId(columns(modelOf(graph))));
});

// Columns runs on the page's main thread at every load.
test("a graph with thousands of routers is laid out in columns within a second", () => {
  const names = Array.from({ length: 3000 }, (_, i) => `r${String(i)}`);
  const large: GraphJSON = {
    nodes: [entrypoint("web"), ...names.flatMap((name) => [router(name), service(name)])],
    edges: names.flatMap((name) => [edge("entrypoint:web", `router:${name}`), edge(`router:${name}`, `service:${name}`)]),
    routerOrders: [{ entryPoint: "entrypoint:web", routers: names }],
  };

  const start = performance.now();
  columns(modelOf(large));

  assert.ok(performance.now() - start < 1000, "layout took a second or more");
});

// Both average to c's row. Only "middle" loses by moving: far's rows lie above and below,
// so anywhere between them its links are as long in sum. Pushed down, or sharing the place
// half each, "middle" would leave its row.
test("of services that crowd each other, the one that loses most by moving keeps its place", () => {
  const routers = ["a", "b", "c", "d", "e"];
  const uses = (name: string, target: string): EdgeJSON => edge(`router:${name}`, `service:${target}`);
  const crowded: GraphJSON = {
    nodes: [entrypoint("web"), ...routers.map(router), service("far"), service("middle")],
    edges: [...routers.map((name) => edge("entrypoint:web", `router:${name}`)), uses("a", "far"), uses("e", "far"), uses("c", "middle")],
    routerOrders: [{ entryPoint: "entrypoint:web", routers: routers.map((name) => `router:${name}`) }],
  };

  const placed = columns(modelOf(crowded));
  const c = placed.rows[2]?.box;
  assert.ok(c);

  assert.equal(centreY(boxOf(placed, "service:middle")), centreY(c));
  assert.equal(overlaps(placed.services.map((item) => item.box)), false);
});

// An entrypoint box is taller than a row: one per row would push the next ones ever further down.
test("entrypoints that crowd each other move apart around the middle of their rows", () => {
  const twoEntryPoints: GraphJSON = {
    nodes: [entrypoint("one"), entrypoint("two"), router("a"), router("b")],
    edges: [edge("entrypoint:one", "router:a"), edge("entrypoint:two", "router:b")],
  };

  const placed = columns(modelOf(twoEntryPoints));
  const [one, two] = [boxOf(placed, "entrypoint:one"), boxOf(placed, "entrypoint:two")];
  const [a, b] = rowBoxes(placed);
  assert.ok(a && b);

  assert.equal(centreY(one) + centreY(two), centreY(a) + centreY(b));
  assert.equal(overlaps([one, two]), false);
});

// Crowded by the entrypoint below it, the target moves up; the redirecting one must move with it.
test("an entrypoint that only redirects keeps room for the redirects line above its target", () => {
  const crowded: GraphJSON = {
    nodes: [entrypoint("plain", { redirectTo: "entrypoint:web" }), entrypoint("web"), entrypoint("x"), router("a"), router("b")],
    edges: [edge("entrypoint:web", "router:a"), edge("entrypoint:x", "router:b")],
  };

  const placed = columns(modelOf(crowded));
  const [plain, web] = [boxOf(placed, "entrypoint:plain"), boxOf(placed, "entrypoint:web")];

  assert.ok(web.y - (plain.y + plain.height) >= 24, `only ${String(web.y - (plain.y + plain.height))}px between them`);
});

// Rows r0 to r9 on web; "many" serves r0, r1 and r9, "one" serves r3. The average of its rows
// puts "many" below "one", which crosses both of its upper links; above, only its lowest one crosses.
const tangledNames = Array.from({ length: 10 }, (_, i) => `r${String(i)}`);
const uses = (row: number, name: string): EdgeJSON => edge(`router:r${String(row)}`, `service:${name}`);
const tangled: GraphJSON = {
  nodes: [entrypoint("web"), ...tangledNames.map(router), service("many"), service("one")],
  edges: [...tangledNames.map((name) => edge("entrypoint:web", `router:${name}`)), uses(0, "many"), uses(1, "many"), uses(9, "many"), uses(3, "one")],
  routerOrders: [{ entryPoint: "entrypoint:web", routers: tangledNames.map((name) => `router:${name}`) }],
};

test("a service goes above its neighbour when that crosses fewer links", () => {
  assert.equal(layoutCost(modelOf(tangled), columns(modelOf(tangled))).crossings, 1);
});

// One row each on a, b and c; a's and c's rows use x, b's uses y. In name order, b's row sits
// between the two rows that use x.
const shared: GraphJSON = {
  nodes: [...["a", "b", "c"].map((name) => entrypoint(name)), ...["a1", "b1", "c1"].map(router), service("x"), service("y")],
  edges: [
    ...["a", "b", "c"].map((name) => edge(`entrypoint:${name}`, `router:${name}1`)),
    edge("router:a1", "service:x"),
    edge("router:b1", "service:y"),
    edge("router:c1", "service:x"),
  ],
};

test("entrypoints of a zone, and their rows, go in the order that crosses fewest links", () => {
  assert.equal(layoutCost(modelOf(shared), columns(modelOf(shared))).crossings, 0);
});

// What the layout before this one cost on each fixture, measured with layoutCost; the
// problems are the fixtures built to show what it did badly.
const problems = [
  { name: "a service between its rows", graph: tangled, before: { crossings: 2, travel: 1182 } },
  { name: "entrypoints sharing a service", graph: shared, before: { crossings: 1, travel: 172 } },
];
const exampleSnapshot = JSON.parse(readFileSync(new URL("../../../../browser/testdata/graph.golden.json", import.meta.url), "utf8")) as GraphJSON;
const fixtures = [
  { name: "the example snapshot", graph: exampleSnapshot, before: { crossings: 0, travel: 96 } },
  { name: "a child and a shared service", graph, before: { crossings: 0, travel: 96 } },
  ...problems,
];

test("on every fixture the layout crosses no more links, and runs them no further up or down, than the one before", () => {
  fixtures.forEach(({ name, graph: fixture, before }) => {
    const now = layoutCost(modelOf(fixture), columns(modelOf(fixture)));
    assert.ok(now.crossings <= before.crossings, `${name}: ${String(now.crossings)} crossings, ${String(before.crossings)} before`);
    assert.ok(now.travel <= before.travel, `${name}: ${String(now.travel)}px up or down, ${String(before.travel)}px before`);
  });
});

test("where the layout before crossed links or ran them far, this one does less of both", () => {
  problems.forEach(({ name, graph: fixture, before }) => {
    const now = layoutCost(modelOf(fixture), columns(modelOf(fixture)));
    assert.ok(now.crossings < before.crossings && now.travel < before.travel, `${name}: ${JSON.stringify(now)}, before ${JSON.stringify(before)}`);
  });
});

// Fewest crossings would put a lan entrypoint between the two Internet ones, and a's rows the other way round.
test("however the entrypoints are ordered, an entrypoint's rows stay in Traefik's order", () => {
  const zones: GraphJSON = {
    nodes: [
      ...[entrypoint("a"), entrypoint("b"), entrypoint("c", { zone: "lan" }), entrypoint("d", { zone: "lan" })],
      ...["a1", "a2", "b1", "c1", "d1"].map(router),
      ...[service("x"), service("y")],
    ],
    edges: [
      ...["a1", "a2", "b1", "c1", "d1"].map((name) => edge(`entrypoint:${name.slice(0, 1)}`, `router:${name}`)),
      ...["a2", "c1"].map((name) => edge(`router:${name}`, "service:x")),
      ...["a1", "b1", "d1"].map((name) => edge(`router:${name}`, "service:y")),
    ],
    routerOrders: [{ entryPoint: "entrypoint:a", routers: ["router:a1", "router:a2"] }],
  };

  const order = columns(modelOf(zones)).rows.map((placed) => placed.row.router.replace("router:", ""));

  assert.deepEqual(order.filter((name) => name.startsWith("a")), ["a1", "a2"], "a's rows in Traefik's order");
});

// The Internet entrypoint and the LAN one both serve the three shared routers. With the Internet first, their
// rows lie the whole LAN list apart and every line between them crosses the services of the rows in between.
// Side by side, only the three lines of the two copies of the shared rows still cross each other.
test("entrypoints of different zones swap places when that crosses fewer links", () => {
  const own = Array.from({ length: 8 }, (_, i) => `own${String(i)}`);
  const shared = ["s1", "s2", "s3"];
  const zoned: GraphJSON = {
    nodes: [entrypoint("public"), entrypoint("lan", { zone: "lan" }), ...[...own, ...shared].map(router), ...[...own, ...shared].map(service)],
    edges: [
      ...shared.map((name) => edge("entrypoint:public", `router:${name}`)),
      ...[...own, ...shared].map((name) => edge("entrypoint:lan", `router:${name}`)),
      ...[...own, ...shared].map((name) => edge(`router:${name}`, `service:${name}`)),
    ],
    routerOrders: [
      { entryPoint: "entrypoint:public", routers: shared.map((name) => `router:${name}`) },
      { entryPoint: "entrypoint:lan", routers: [...own, ...shared].map((name) => `router:${name}`) },
    ],
  };

  assert.equal(layoutCost(modelOf(zoned), columns(modelOf(zoned))).crossings, 3);
});

// Ordering a zone's entrypoints lays the graph out again and again: the data must not decide how often.
test("thousands of routers on a hundred entrypoints of one zone are laid out within a second", () => {
  const entryPoints = Array.from({ length: 100 }, (_, i) => `e${String(i)}`);
  const routersOf = (name: string): readonly string[] => Array.from({ length: 30 }, (_, i) => `${name}r${String(i)}`);
  const services = Array.from({ length: 50 }, (_, i) => `s${String(i)}`);
  const large: GraphJSON = {
    nodes: [...entryPoints.map((name) => entrypoint(name)), ...entryPoints.flatMap(routersOf).map(router), ...services.map(service)],
    edges: entryPoints.flatMap((name, e) =>
      routersOf(name).flatMap((routerName, r) => [edge(`entrypoint:${name}`, `router:${routerName}`), edge(`router:${routerName}`, `service:s${String((e * 7 + r * 13) % 50)}`)]),
    ),
  };

  const start = performance.now();
  columns(modelOf(large));

  assert.ok(performance.now() - start < 1000, "layout took a second or more");
});

// Choosing the order must not depend on the order the API lists things in either.
test("the same routing in a different order gets the same layout, swapped boxes and all", () => {
  const byId = (placed: Columns): readonly (readonly [string, Box])[] =>
    [...placed.entryPoints, ...placed.rows, ...placed.services].map((item) => [item.id, item.box] as const).toSorted(([a], [b]) => a.localeCompare(b));

  problems.forEach(({ graph: fixture }) => {
    const reordered: GraphJSON = { ...fixture, nodes: fixture.nodes.toReversed(), edges: fixture.edges.toReversed() };
    assert.deepEqual(byId(columns(modelOf(reordered))), byId(columns(modelOf(fixture))));
  });
});

// Its only line runs to the parent; the children hang off the parent.
test("an entrypoint sits level with its root rows, not the middle of their children", () => {
  const children = ["c1", "c2", "c3", "c4"];
  const family: GraphJSON = {
    nodes: [entrypoint("web"), router("root"), ...children.map(router)],
    edges: [edge("entrypoint:web", "router:root"), ...children.map((name) => edge("router:root", `router:${name}`))],
  };

  const placed = columns(modelOf(family));
  const root = placed.rows[0]?.box;
  assert.ok(root);

  assert.equal(centreY(boxOf(placed, "entrypoint:web")), centreY(root));
});
