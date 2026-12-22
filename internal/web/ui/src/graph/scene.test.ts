import assert from "node:assert/strict";
import { test } from "node:test";

import type { FindingJSON, GraphJSON, NodeJSON, StatusJSON, ZoneJSON } from "../model/graph.ts";
import { modelOf } from "../model/model.ts";
import { rowKey } from "../model/rows.ts";
import { drawnEntryPoints } from "./drawn-entrypoints.ts";
import { scene, type SceneNode } from "./scene.ts";
import type { Part, SceneEdge } from "./shapes.ts";

const web: NodeJSON = { id: "entrypoint:web", kind: "entrypoint", name: "web", address: ":80", zone: "public", zoneSource: "configured" };
const app: NodeJSON = {
  id: "router:app@docker",
  kind: "router",
  name: "app@docker",
  status: "enabled",
  hosts: ["app.example"],
  paths: ["/api"],
};
const appService: NodeJSON = { id: "service:app@docker", kind: "service", name: "app@docker" };

const chain: GraphJSON = {
  nodes: [web, app, appService],
  edges: [
    { from: "entrypoint:web", to: "router:app@docker" },
    { from: "router:app@docker", to: "service:app@docker" },
  ],
  routerOrders: [{ entryPoint: "entrypoint:web", routers: ["router:app@docker"] }],
};

const nodeOf = (graph: GraphJSON, id: string): SceneNode => {
  const found = scene(modelOf(graph)).nodes.find((node) => node.id === id);
  assert.ok(found, `no node ${id}`);
  return found;
};

const texts = (node: SceneNode): readonly string[] => node.parts.flatMap((part: Part) => part.text ?? []);

test("entrypoints, router rows and services are drawn left to right, named for assistive technology", () => {
  const nodes = scene(modelOf(chain)).nodes.map(({ id, name, box }) => ({ id, name, x: box.x }));

  assert.deepEqual(
    nodes.map(({ id, name }) => ({ id, name })),
    [
      { id: "entrypoint:web", name: "web" },
      { id: "router:app@docker", name: "app@docker" },
      { id: "service:app@docker", name: "app@docker" },
    ],
  );
  const [entryPoint = 0, row = 0, service = 0] = nodes.map((node) => node.x);
  assert.ok(entryPoint < row && row < service, "x increases along the flow");
});

// Classes drive styling: kind for every node, a router's status unless it is
// simply enabled, an entrypoint's zone, and only known values (defense in depth: the
// server sends, and parseGraphJSON lets through, only the generated values; the casts
// forge others).
test("a node is classed by kind, a router by a status other than enabled, an entrypoint by zone, known values only", () => {
  const classes = scene(modelOf({
    nodes: [
      { id: "router:a", kind: "router", name: "a", status: "warning" },
      { id: "router:b", kind: "router", name: "b", status: "enabled" },
      { id: "service:s", kind: "service", name: "s", status: "disabled" },
      { id: "router:c", kind: "router", name: "c", status: "<b> onerror=alert(1)" as StatusJSON },
      { id: "entrypoint:e", kind: "entrypoint", name: "e", zone: "unknown" },
      { id: "entrypoint:f", kind: "entrypoint", name: "f", zone: "<i>" as ZoneJSON },
    ],
    edges: [],
  })).nodes.map((node) => node.classes);

  assert.deepEqual(classes, [
    ["entrypoint", "zone-unknown"],
    ["entrypoint"],
    ["router", "warning"],
    ["router"],
    ["router"],
    ["service", "unused"],
  ]);
});

test("a router row shows the host and path its rule matches; the box comes first", () => {
  const row = nodeOf(chain, "router:app@docker");

  assert.equal(row.parts[0]?.tag, "rect");
  assert.deepEqual(texts(row), ["app.example/api"]);
});

const rowLabel = (fields: Partial<NodeJSON>): readonly string[] =>
  texts(nodeOf({ ...chain, nodes: [web, { ...app, hosts: [], paths: [], ...fields }, appService] }, app.id));

test("a row says how many more hosts and paths the rule matches than it shows", () => {
  assert.deepEqual(rowLabel({ hosts: ["a.example", "b.example"], hostPatterns: ["^c"], paths: ["/x", "/y"] }), [
    "a.example/x +3",
  ]);
});

test("a rule without a host reads as any host; a host pattern shows as written", () => {
  assert.deepEqual(
    [rowLabel({ anyHost: true, paths: ["/metrics"] }), rowLabel({ hostPatterns: ["^.+\\.example$"] })],
    [["any host/metrics"], ["^.+\\.example$"]],
  );
});

// Without a read rule there are no hosts to show, which isn't "any host".
test("a row whose rule graefik cannot read shows the router's name", () => {
  assert.deepEqual(rowLabel({ ruleError: "unknown matcher" }), ["app@docker"]);
});

test("a label too long for its box is cut short with an ellipsis", () => {
  const [label = ""] = rowLabel({
    hosts: ["a-very-long-subdomain.of-an-even-longer-domain.example"],
    paths: ["/and/a/long/path/too"],
  });

  assert.ok(label.length < 50 && label.endsWith("…"), label);
});

test("an entrypoint box shows its name and port, its zone and its middlewares or redirect", () => {
  const lan: NodeJSON = {
    ...web,
    id: "entrypoint:lan",
    name: "lan",
    address: "0.0.0.0:8443",
    zone: "lan",
    zoneSource: "inferred",
    middlewares: ["allow@file", "auth@file"],
  };
  const plain: NodeJSON = { id: "entrypoint:plain", kind: "entrypoint", name: "plain", zone: "unknown", redirectTo: "entrypoint:web" };
  const graph: GraphJSON = { nodes: [web, lan, plain], edges: [] };

  assert.deepEqual(
    [web, lan, plain].map((entryPoint) => texts(nodeOf(graph, entryPoint.id))),
    [
      ["web :80", "Internet", "no middlewares"],
      ["lan :8443", "LAN (inferred)", "allow@file, auth@file"],
      ["plain", "Unknown reach", "redirect to web"],
    ],
  );
});

// The three lines sit one even step apart.
test("an entrypoint box's three lines are evenly spaced", () => {
  const entryPoint = nodeOf({ nodes: [web], edges: [] }, web.id);

  const baselines = entryPoint.parts.filter((part) => part.tag === "text").map((part) => Number(part.attributes.y));
  const [first = 0, second = 0, third = 0] = baselines;

  assert.deepEqual([second - first, third - second], [13, 13]);
});

test("a service box shows its name", () => {
  assert.deepEqual(texts(nodeOf(chain, "service:app@docker")), ["app@docker"]);
});

const endsOf = (path: string): readonly number[] => {
  const numbers = (path.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
  return [...numbers.slice(0, 2), ...numbers.slice(-2)];
};

type Sides = { readonly left: number; readonly right: number; readonly middle: number };

const sidesOf = ({ box }: SceneNode): Sides => ({ left: box.x, right: box.x + box.width, middle: box.y + box.height / 2 });

test("edges run from an entrypoint's right side to a row's left side, and from the row to its service", () => {
  const [entryPoint, row, service] = [web, app, appService].map((node) => sidesOf(nodeOf(chain, node.id)));
  assert.ok(entryPoint && row && service);

  assert.deepEqual(
    scene(modelOf(chain)).edges.map((edge) => endsOf(edge.path)),
    [
      [entryPoint.right, entryPoint.middle, row.left, row.middle],
      [row.right, row.middle, service.left, service.middle],
    ],
  );
});

const child: NodeJSON = { ...app, id: "router:child@docker", name: "child@docker" };

const parentAndChild: GraphJSON = {
  ...chain,
  nodes: [web, { ...app, paths: [] }, child, appService],
  edges: [
    { from: "entrypoint:web", to: app.id },
    { from: app.id, to: child.id },
    { from: child.id, to: appService.id },
  ],
};

// A child is reached through its parent, not from the entrypoint directly.
test("a child row hangs off its parent's row, not off the entrypoint", () => {
  const edges = scene(modelOf(parentAndChild)).edges.map((edge) => endsOf(edge.path));
  const [parentRow, childRow] = [app, child].map((node) => sidesOf(nodeOf(parentAndChild, node.id)));
  assert.ok(parentRow && childRow);

  const [startX = 0, , endX, endY] = edges[1] ?? [];
  assert.equal(edges.length, 3);
  assert.deepEqual([endX, endY], [childRow.left, childRow.middle], "second edge ends at the child");
  assert.ok(startX > parentRow.left && startX < childRow.left, "it leaves the parent from below");
});

test("an entrypoint redirect is a labelled line between the two entrypoints", () => {
  const plain: NodeJSON = { ...web, id: "entrypoint:plain", name: "plain", redirectTo: "entrypoint:web" };
  const graph: GraphJSON = { ...chain, nodes: [plain, ...chain.nodes] };

  const redirects = scene(modelOf(graph)).edges.filter((edge) => edge.classes.includes("redirect"));

  assert.deepEqual(
    redirects.map((edge) => edge.label?.text),
    ["redirects"],
  );
});

// Keys tie what the panel selects to what the graph draws: a router is a
// row on each of its entrypoints, and a path is lit edge by edge.
test("each box has its own key, a router once per entrypoint, and each edge names the keys of its ends", () => {
  const plain: NodeJSON = { ...web, id: "entrypoint:plain", name: "plain", redirectTo: "entrypoint:web" };
  const secure: NodeJSON = { ...web, id: "entrypoint:secure", name: "secure" };
  const graph: GraphJSON = {
    nodes: [plain, secure, ...chain.nodes],
    edges: [{ from: "entrypoint:secure", to: "router:app@docker" }, ...chain.edges],
    routerOrders: [...(chain.routerOrders ?? []), { entryPoint: "entrypoint:secure", routers: ["router:app@docker"] }],
  };
  const [onPlain, onSecure, onWeb] = ["plain", "secure", "web"].map((name) => rowKey({ router: app.id, entryPoint: `entrypoint:${name}` }));
  const drawn = scene(modelOf(graph));

  assert.deepEqual(drawn.nodes.map((node) => node.key).toSorted(), [onSecure, onWeb, "entrypoint:plain", "entrypoint:secure", "entrypoint:web", "service:app@docker"].toSorted());
  assert.ok(onPlain !== undefined && !drawn.nodes.some((node) => node.key === onPlain));
  assert.deepEqual(drawn.edges.map((edge) => edge.ends).toSorted(), [
    ["entrypoint:plain", "entrypoint:web"],
    ["entrypoint:secure", onSecure],
    ["entrypoint:web", onWeb],
    [onSecure, "service:app@docker"],
    [onWeb, "service:app@docker"],
  ].toSorted());
});

test("a child's edge names its parent's row and its own", () => {
  const [parentRow, childRow] = [app, child].map((node) => nodeOf(parentAndChild, node.id).key);

  assert.ok(scene(modelOf(parentAndChild)).edges.some((edge) => edge.ends[0] === parentRow && edge.ends[1] === childRow));
});

// Entrypoints a, b, c each with a row of their own, so b sits between a and c.
const entryPointWithRow = (name: string, redirectTo?: string): readonly [NodeJSON, NodeJSON] => [
  { ...web, id: `entrypoint:${name}`, name, ...(redirectTo === undefined ? {} : { redirectTo }) },
  { ...app, id: `router:${name}`, name },
];

const redirectAroundB: GraphJSON = {
  nodes: [...entryPointWithRow("a", "entrypoint:c"), ...entryPointWithRow("b"), ...entryPointWithRow("c")],
  edges: ["a", "b", "c"].map((name) => ({ from: `entrypoint:${name}`, to: `router:${name}` })),
};

const redirectOf = (graph: GraphJSON): SceneEdge => {
  const found = scene(modelOf(graph)).edges.find((edge) => edge.classes.includes("redirect"));
  assert.ok(found, "no redirect edge");
  return found;
};

const xsOf = (path: string): readonly number[] =>
  (path.match(/-?\d+(\.\d+)?/g) ?? []).map(Number).filter((_, i) => i % 2 === 0);

// A line behind a box would hide where it ends: it goes round the boxes between.
test("an entrypoint redirect runs left of the entrypoint boxes between the two", () => {
  const between = sidesOf(nodeOf(redirectAroundB, "entrypoint:b"));
  const xs = xsOf(redirectOf(redirectAroundB).path);

  assert.ok(
    xs.every((x) => x <= between.left),
    `the line stays left of the box between, x: ${xs.join(" ")}`,
  );
});

// Fit shows the whole drawing: every box.
test("the bounds enclose every box", () => {
  const drawn = scene(modelOf(chain));
  const right = Math.max(...drawn.nodes.map((node) => sidesOf(node).right));

  assert.equal(drawn.bounds.x, 0);
  assert.equal(drawn.bounds.x + drawn.bounds.width, right);
});

// Fit must not cut off a line routed round boxes, nor its label.
test("the bounds enclose the gutter of a redirect routed round boxes", () => {
  const drawn = scene(modelOf(redirectAroundB));
  const xs = xsOf(redirectOf(redirectAroundB).path);
  const labelX = redirectOf(redirectAroundB).label?.position.x ?? 0;

  assert.ok(drawn.bounds.x < Math.min(...xs, labelX), `bounds start at ${String(drawn.bounds.x)}`);
});

// Fit must not cut off the "unused" written right of a service's box.
test("the bounds enclose the note beside an unused service", () => {
  const graph: GraphJSON = { ...chain, nodes: [...chain.nodes, { id: "service:old@file", kind: "service", name: "old@file" }] };
  const drawn = scene(modelOf(graph));
  const note = nodeOf(graph, "service:old@file").parts.find((part) => part.text === "unused");
  const noteStart = sidesOf(nodeOf(graph, "service:old@file")).left + Number(note?.attributes.x);
  const someOfTheNote = 25; // "unused" at 11px is wider

  assert.ok(drawn.bounds.x + drawn.bounds.width >= noteStart + someOfTheNote, `bounds end at ${String(drawn.bounds.x + drawn.bounds.width)}, the note starts at ${String(noteStart)}`);
});

test("an empty graph has empty bounds", () => {
  assert.deepEqual(scene(modelOf({ nodes: [], edges: [] })).bounds, { x: 0, y: 0, width: 0, height: 0 });
});

const guarded: GraphJSON = {
  ...chain,
  nodes: [web, { ...app, middlewares: ["auth@file"], ways: [{ entryPoint: "entrypoint:web", guard: "none" }] }, appService],
  middlewares: [{ name: "auth@file", type: "forwardauth", role: "other" }],
};

const pillsOf = (node: SceneNode): readonly string[] =>
  node.parts.filter((part) => (part.attributes.class ?? "").startsWith("pill ")).map((part) => part.attributes.class ?? "");

test("a row draws its gates as pills at its right end, each with its text", () => {
  const row = nodeOf(guarded, app.id);

  assert.deepEqual(pillsOf(row), ["pill role-other", "pill gap gap-danger"]);
  assert.deepEqual(texts(row).slice(1), ["auth", "no login"]);
  const lastPill = row.parts.filter((part) => part.tag === "rect").at(-1)?.attributes ?? {};
  assert.ok(Number(lastPill.x) + Number(lastPill.width) <= Number(row.parts[0]?.attributes.width), "inside the row");
});

test("a row is classed by its risk", () => {
  assert.ok(nodeOf(guarded, app.id).classes.includes("risk-danger"));
  assert.ok(!nodeOf(chain, app.id).classes.some((name) => name.startsWith("risk-")));
});

test("a service no router uses is classed unused and says so", () => {
  const graph: GraphJSON = { ...chain, nodes: [...chain.nodes, { id: "service:old@file", kind: "service", name: "old@file" }] };

  const [used, unused] = [nodeOf(graph, appService.id), nodeOf(graph, "service:old@file")];

  assert.deepEqual([used.classes, unused.classes], [["service"], ["service", "unused"]]);
  assert.deepEqual(texts(unused), ["old@file", "unused"]);
});

test("a router row is named by what it shows, its id and gates; the router's name is its description", () => {
  const row = nodeOf(chain, "router:app@docker");

  assert.equal(row.label, "app.example/api");
  assert.equal(row.description, "app@docker");
});

const crowded: GraphJSON = {
  ...guarded,
  nodes: [
    web,
    { ...app, middlewares: ["alpha@file", "bravo@file", "charlie@file", "delta@file", "echo@file", "foxtrot@file"], ways: [{ entryPoint: "entrypoint:web", guard: "none" }] },
    appService,
  ],
  middlewares: ["alpha", "bravo", "charlie", "delta", "echo", "foxtrot"].map((name) => ({ name: `${name}@file`, type: "headers", role: "other" })),
};

test("gates that do not fit leave the label its room: the last ones stay, a +N pill counts the others", () => {
  const row = nodeOf(crowded, app.id);
  const [label = "", ...pillTexts] = texts(row);

  assert.equal(label, "app.example/api");
  assert.match(pillTexts[0] ?? "", /^\+\d+$/);
  assert.equal(pillTexts.at(-1), "no login");
  assert.ok(pillTexts.length < 7, `${String(pillTexts.length)} pills`);
  const firstPill = row.parts.find((part) => (part.attributes.class ?? "").startsWith("pill "));
  assert.ok(Number(firstPill?.attributes.x) >= 150, "the label keeps at least 150px");
});

test("an entrypoint box whose middlewares do not fit names the first ones and counts the rest", () => {
  const busy: NodeJSON = { id: "entrypoint:busy", kind: "entrypoint", name: "busy", zone: "public", middlewares: ["allow@file", "auth@file", "headers@file", "compress@file"] };

  const [, , middlewares = ""] = texts(nodeOf({ nodes: [busy], edges: [] }, busy.id));

  assert.equal(middlewares, "allow@file, +3");
});

test("an entrypoint box is named by everything it shows, its middlewares in full", () => {
  const busy: NodeJSON = { id: "entrypoint:busy", kind: "entrypoint", name: "busy", address: ":80", zone: "public", middlewares: ["allow@file", "auth@file", "headers@file", "compress@file"] };

  assert.equal(nodeOf({ nodes: [busy], edges: [] }, busy.id).label, "busy :80, Internet, allow@file, auth@file, headers@file, compress@file");
});

// Drawn above the entrypoint it redirects to, "first" is not first by name.
test("the entrypoints are listed as the graph draws them, top to bottom", () => {
  const entryPoint = (name: string, fields: Partial<NodeJSON> = {}): NodeJSON => ({ id: `entrypoint:${name}`, kind: "entrypoint", name, zone: "public", ...fields });
  const graph: GraphJSON = {
    nodes: [entryPoint("a"), entryPoint("b"), entryPoint("first", { redirectTo: "entrypoint:b" }), app],
    edges: [{ from: "entrypoint:b", to: "router:app@docker" }],
  };
  const drawn = scene(modelOf(graph));
  const topOf = (id: string): number => drawn.nodes.find((node) => node.id === id)?.box.y ?? Number.NaN;

  const listed = drawnEntryPoints(modelOf(graph), drawn).map((node) => node.id);

  assert.deepEqual(listed, ["entrypoint:first", "entrypoint:b", "entrypoint:a"]);
  assert.deepEqual(listed, listed.toSorted((one, other) => topOf(one) - topOf(other)));
});

const zoned = (zone: ZoneJSON, name: string, routers: readonly string[]): GraphJSON => ({
  nodes: [
    { id: `entrypoint:${name}`, kind: "entrypoint", name, zone },
    ...routers.map((router): NodeJSON => ({ id: `router:${router}`, kind: "router", name: router, status: "enabled" })),
  ],
  edges: routers.map((router) => ({ from: `entrypoint:${name}`, to: `router:${router}` })),
  routerOrders: [{ entryPoint: `entrypoint:${name}`, routers: routers.map((router) => `router:${router}`) }],
});

const merged = (graphs: readonly GraphJSON[]): GraphJSON => ({
  nodes: graphs.flatMap((graph) => graph.nodes),
  edges: graphs.flatMap((graph) => graph.edges),
  routerOrders: graphs.flatMap((graph) => graph.routerOrders ?? []),
});

test("the rows of each zone sit on a band that names it", () => {
  const drawn = scene(modelOf(merged([zoned("public", "web", ["a", "b", "c"]), zoned("lan", "private", ["d", "e", "f"])])));

  const bands = drawn.bands.map((band) => ({ classes: band.classes, label: band.parts.flatMap((part) => part.text ?? []) }));
  assert.deepEqual(bands, [
    { classes: ["zone-public"], label: ["Internet"] },
    { classes: ["zone-lan"], label: ["LAN"] },
  ]);
  const [first, second] = drawn.bands;
  const rowBoxes = (names: readonly string[]) => drawn.nodes.filter((node) => names.includes(node.name)).map((node) => node.box);
  assert.ok(first && second);
  assert.ok(rowBoxes(["a", "b", "c"]).every((box) => box.y >= first.box.y && box.y + box.height <= first.box.y + first.box.height), "Internet rows inside their band");
  assert.ok(rowBoxes(["d", "e", "f"]).every((box) => box.y >= second.box.y && box.y + box.height <= second.box.y + second.box.height), "LAN rows inside theirs");
  assert.ok(first.box.y + first.box.height <= second.box.y, "bands do not overlap");
});

// The label is plain text in the band's top left corner, above the line into the first row.
test("every band is as wide, leaves room for its label and keeps clear of the entrypoint boxes, and the label is not rotated", () => {
  const drawn = scene(modelOf(merged([zoned("public", "web", ["a", "b", "c"]), zoned("lan", "private", ["d", "e", "f"]), zoned("unknown", "metrics", ["g", "h", "i"])])));
  const entryPointsRight = Math.max(...drawn.nodes.filter((node) => node.classes.includes("entrypoint")).map((node) => node.box.x + node.box.width));

  assert.equal(drawn.bands.length, 3);
  assert.equal(new Set(drawn.bands.map((band) => `${String(band.box.x)}:${String(band.box.width)}`)).size, 1, "all bands start and end alike");
  assert.ok(drawn.bands.every((band) => band.box.x > entryPointsRight), "no band reaches under an entrypoint box");
  assert.ok(drawn.bands.every((band) => band.box.x < (drawn.nodes.find((node) => node.name === "a")?.box.x ?? 0) - "Internet".length * 5.5 - 12), "room for the longest label");
  assert.ok(drawn.bands.every((band) => band.parts.every((part) => part.attributes.transform === undefined)), "no part is rotated");
});

test("a placeholder service is classed and named as one", () => {
  const noop: NodeJSON = { id: "service:noop@internal", kind: "service", name: "noop@internal", placeholder: true };

  const drawn = nodeOf({ nodes: [noop], edges: [{ from: "router:redirect", to: noop.id }] }, noop.id);

  assert.deepEqual(drawn.classes, ["service", "placeholder"]);
  assert.equal(drawn.label, "noop@internal, placeholder");
});

test("a placeholder and an explained unused service have a help bubble inside the right end of their box", () => {
  const noop: NodeJSON = { id: "service:noop@internal", kind: "service", name: "noop@internal", placeholder: true };
  const byDefault: NodeJSON = { id: "service:a-b@docker", kind: "service", name: "a-b@docker" };
  const own: NodeJSON = { id: "service:own@file", kind: "service", name: "own@file" };
  const unused = (node: NodeJSON, detail?: string): FindingJSON => ({ check: "unused-service", level: "note", node: node.id, title: "unused", ...(detail === undefined ? {} : { detail }) });
  const drawn = scene(modelOf({ ...chain, nodes: [...chain.nodes, noop, byDefault, own], findings: [unused(byDefault, "why it is there"), unused(own)] }));
  const rightEndOf = (id: string) => {
    const { box } = drawn.nodes.find((node) => node.id === id) ?? assert.fail(`no box ${id}`);
    return { x: box.x + box.width - 12, y: box.y + box.height / 2 };
  };

  assert.deepEqual(
    drawn.nodes.flatMap((node) => (node.help === undefined ? [] : [{ id: node.id, help: node.help }])).toSorted((a, b) => a.id.localeCompare(b.id)),
    [
      { id: byDefault.id, help: { at: rightEndOf(byDefault.id), topic: "default-service", detail: "why it is there" } },
      { id: noop.id, help: { at: rightEndOf(noop.id), topic: "placeholder" } },
    ],
  );
});

test("a name stops short of the help bubble in its box", () => {
  const long = "a-very-long-service-name-that-no-box-can-hold@docker";
  const service: NodeJSON = { id: `service:${long}`, kind: "service", name: long };
  const nameIn = (findings: GraphJSON["findings"]) => texts(nodeOf({ nodes: [service], edges: [], findings: findings ?? [] }, service.id))[0] ?? "";

  const explained = nameIn([{ check: "unused-service", level: "note", node: service.id, title: "unused", detail: "why" }]);

  assert.ok(explained.length < nameIn([]).length, explained);
});
