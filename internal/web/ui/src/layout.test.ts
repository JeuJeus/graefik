import assert from "node:assert/strict";
import { test } from "node:test";

import type { EdgeJSON, GraphJSON, NodeJSON } from "./graph.ts";
import { layout, type Position } from "./layout.ts";

const node = (id: string): NodeJSON => {
  const [kind = "", name = ""] = id.split(":");
  return { id, kind, name };
};

const edge = (from: string, to: string): EdgeJSON => ({ from, to });

const graphOf = (ids: readonly string[], edges: readonly EdgeJSON[]): GraphJSON => ({ nodes: ids.map(node), edges });

const positionOf = (positions: ReadonlyMap<string, Position>, id: string): Position => {
  const position = positions.get(id);
  assert.ok(position, `no position for ${id}`);
  return position;
};

test("traffic flows left to right: entrypoint, router, service side by side", () => {
  const positions = layout(
    graphOf(
      ["service:app", "router:web", "entrypoint:web"],
      [edge("entrypoint:web", "router:web"), edge("router:web", "service:app")],
    ),
  );

  const [entrypoint, router, service] = ["entrypoint:web", "router:web", "service:app"].map((id) =>
    positionOf(positions, id),
  );
  assert.ok(entrypoint && router && service);
  assert.ok(entrypoint.x < router.x && router.x < service.x, "x increases along the flow");
  assert.deepEqual([router.y, service.y], [entrypoint.y, entrypoint.y]);
});

test("nodes sharing a column are stacked evenly, centred on the same axis as the other columns", () => {
  const positions = layout(
    graphOf(
      ["entrypoint:web", "router:a", "router:b", "router:c"],
      [edge("entrypoint:web", "router:a"), edge("entrypoint:web", "router:b"), edge("entrypoint:web", "router:c")],
    ),
  );

  const ys = ["router:a", "router:b", "router:c"].map((id) => positionOf(positions, id).y).toSorted((a, b) => a - b);
  const [top = 0, middle = 0, bottom = 0] = ys;
  assert.ok(top < middle, "routers do not overlap");
  assert.equal(middle - top, bottom - middle, "even spacing");
  assert.equal(middle, positionOf(positions, "entrypoint:web").y, "centred on the entrypoint's axis");
});

test("services line up in the last column, also behind shorter router chains", () => {
  const positions = layout(
    graphOf(
      ["entrypoint:web", "router:parent", "router:child", "router:flat", "service:nested", "service:flat"],
      [
        edge("entrypoint:web", "router:parent"),
        edge("router:parent", "router:child"),
        edge("router:child", "service:nested"),
        edge("entrypoint:web", "router:flat"),
        edge("router:flat", "service:flat"),
      ],
    ),
  );

  assert.ok(positionOf(positions, "router:parent").x < positionOf(positions, "router:child").x, "child after parent");
  assert.ok(positionOf(positions, "router:child").x < positionOf(positions, "service:nested").x);
  assert.equal(positionOf(positions, "service:flat").x, positionOf(positions, "service:nested").x);
});

// Router data is untrusted: a parent/child loop must not hang the page.
test("a cycle between routers still gets finite positions", () => {
  const positions = layout(
    graphOf(
      ["entrypoint:web", "router:a", "router:b"],
      [edge("entrypoint:web", "router:a"), edge("router:a", "router:b"), edge("router:b", "router:a")],
    ),
  );

  const coordinates = [...positions.values()].flatMap((position) => [position.x, position.y]);
  assert.equal(positions.size, 3);
  assert.ok(coordinates.every(Number.isFinite));
});

// Fit would shrink the whole graph to make room for empty columns.
test("a cycle between routers leaves no empty columns", () => {
  const services = Array.from({ length: 20 }, (_, i) => `service:s${String(i)}`);
  const positions = layout(
    graphOf(
      ["entrypoint:web", "router:a", "router:b", ...services],
      [edge("entrypoint:web", "router:a"), edge("router:a", "router:b"), edge("router:b", "router:a")],
    ),
  );

  const columns = [...new Set([...positions.values()].map((position) => position.x))].toSorted((a, b) => a - b);
  const gaps = columns.slice(1).map((x, i) => x - (columns[i] ?? 0));
  assert.equal(new Set(gaps).size, 1, `uneven column gaps: ${gaps.join(", ")}`);
});

// Layout runs on the page's main thread at every load: a large Traefik setup
// must not freeze it. The bound is generous; the slow version took seconds.
test("a graph with thousands of routers is laid out within a second", () => {
  const routers = Array.from({ length: 3000 }, (_, i) => String(i));
  const graph = graphOf(
    ["entrypoint:web", ...routers.flatMap((i) => [`router:r${i}`, `service:s${i}`])],
    routers.flatMap((i) => [edge("entrypoint:web", `router:r${i}`), edge(`router:r${i}`, `service:s${i}`)]),
  );

  const start = performance.now();
  layout(graph);

  assert.ok(performance.now() - start < 1000, "layout took a second or more");
});

// A refresh with unchanged data must not move anything, whatever order the API lists it in.
test("the same graph in a different order gets the same positions", () => {
  const ids = ["entrypoint:web", "entrypoint:websecure", "router:a", "router:b", "service:x", "service:y"];
  const edges = [
    edge("entrypoint:web", "router:b"),
    edge("entrypoint:websecure", "router:a"),
    edge("router:a", "service:x"),
    edge("router:b", "service:y"),
    edge("router:b", "service:x"),
  ];

  assert.deepEqual(layout(graphOf(ids.toReversed(), edges.toReversed())), layout(graphOf(ids, edges)));
});

test("nodes are ordered so that edges do not cross where they need not", () => {
  const graph = graphOf(
    ["entrypoint:a", "entrypoint:b", "router:x", "router:y", "service:p", "service:q"],
    [
      edge("entrypoint:a", "router:y"),
      edge("entrypoint:b", "router:x"),
      edge("router:y", "service:q"),
      edge("router:x", "service:p"),
    ],
  );

  assert.equal(crossings(layout(graph), graph.edges), 0);
});

// Two edges between the same pair of columns cross when their ends swap order.
const crossings = (positions: ReadonlyMap<string, Position>, edges: readonly EdgeJSON[]): number => {
  const ends = edges.map((e) => [positionOf(positions, e.from), positionOf(positions, e.to)] as const);
  return ends
    .flatMap(([from, to], i) => ends.slice(i + 1).map(([otherFrom, otherTo]) => ({ from, to, otherFrom, otherTo })))
    .filter(({ from, to, otherFrom, otherTo }) => from.x === otherFrom.x && to.x === otherTo.x)
    .filter(({ from, to, otherFrom, otherTo }) => (from.y - otherFrom.y) * (to.y - otherTo.y) < 0).length;
};
