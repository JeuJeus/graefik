import assert from "node:assert/strict";
import { test } from "node:test";

import type { GraphJSON, NodeJSON } from "../model/graph.ts";
import { rowKey } from "../model/rows.ts";
import { edgeKey, hostAfter, selectDrawn, selectHosts, selectNode, selectRow, selectTrace, selectsPlaceholder, type Selection } from "./selection.ts";
import { modelOf } from "../model/model.ts";

const entrypoint = (name: string, zone: string): NodeJSON => ({ id: `entrypoint:${name}`, kind: "entrypoint", name, zone });

const router = (name: string, on: readonly string[], fields: Partial<NodeJSON>): NodeJSON => ({
  id: `router:${name}`,
  kind: "router",
  name,
  status: "enabled",
  ways: on.map((entryPoint) => ({ entryPoint: `entrypoint:${entryPoint}`, guard: "none" })),
  ...fields,
});

const service = (name: string): NodeJSON => ({ id: `service:${name}`, kind: "service", name });

const edge = (from: string, to: string) => ({ from, to });

// app.example on web and lan, other.example on web, any host on lan; spare unused.
const graph: GraphJSON = {
  nodes: [
    entrypoint("web", "public"),
    entrypoint("lan", "lan"),
    router("app", ["web", "lan"], { hosts: ["app.example"] }),
    router("other", ["web"], { hosts: ["other.example"] }),
    router("any", ["lan"], {}),
    ...["app", "other", "spare"].map(service),
  ],
  edges: [
    edge("entrypoint:web", "router:app"),
    edge("entrypoint:lan", "router:app"),
    edge("entrypoint:web", "router:other"),
    edge("entrypoint:lan", "router:any"),
    edge("router:app", "service:app"),
    edge("router:other", "service:other"),
    edge("router:any", "service:other"),
  ],
};

const row = (entryPoint: string, name: string): string => rowKey({ router: `router:${name}`, entryPoint: `entrypoint:${entryPoint}` });

const sorted = (selection: Selection): { readonly lit: readonly string[]; readonly hosts: readonly string[] } => ({
  lit: [...selection.lit].toSorted(),
  hosts: selection.hosts,
});

const lit = (keys: readonly string[], hosts: readonly string[] = []) => ({ lit: keys.toSorted(), hosts });

const appWays = lit(["entrypoint:web", "entrypoint:lan", row("web", "app"), row("lan", "app"), "service:app"], ["app.example"]);

test("a host lights every way into it: entrypoint, row and service", () => {
  assert.deepEqual(sorted(selectHosts(modelOf(graph), ["app.example"])), appWays);
});

// As the host cards list them: one router on two entrypoints is two ways.
test("a drawn router row selects its hosts, every way into them", () => {
  assert.deepEqual(sorted(selectDrawn(modelOf(graph), row("web", "app"))), appWays);
});

// Any host is no host to show: the row alone is selected.
test("a drawn row matching any host lights only its own path and selects no host", () => {
  assert.deepEqual(sorted(selectDrawn(modelOf(graph), row("lan", "any"))), lit(["entrypoint:lan", row("lan", "any"), "service:other"]));
});

test("a drawn entrypoint lights its rows' paths", () => {
  assert.deepEqual(
    sorted(selectDrawn(modelOf(graph), "entrypoint:web")),
    lit(["entrypoint:web", row("web", "app"), row("web", "other"), "service:app", "service:other"]),
  );
});

test("a drawn service lights the paths of the rows that use it; an unused one only itself", () => {
  assert.deepEqual(
    [selectDrawn(modelOf(graph), "service:other"), selectDrawn(modelOf(graph), "service:spare")].map(sorted),
    [
      lit(["entrypoint:web", row("web", "other"), "entrypoint:lan", row("lan", "any"), "service:other"]),
      lit(["service:spare"]),
    ],
  );
});

// A finding names a node: a router's hosts, else every row of it.
test("a router node selects its hosts, or lights all its rows when it serves no named host", () => {
  assert.deepEqual(
    [selectNode(modelOf(graph), "router:app"), selectNode(modelOf(graph), "router:any")].map(sorted),
    [appWays, lit(["entrypoint:lan", row("lan", "any"), "service:other"])],
  );
});

const parent = router("parent", ["web"], { hosts: ["p.example"] });
const child = router("child", ["web"], { paths: ["/c"] });
const family: GraphJSON = {
  nodes: [entrypoint("web", "public"), parent, child, service("c")],
  edges: [edge("entrypoint:web", "router:parent"), edge("router:parent", "router:child"), edge("router:child", "service:c")],
};

test("a row lights its own path only; a child's runs through its parent", () => {
  assert.deepEqual(
    sorted(selectRow(modelOf(family), { router: "router:child", entryPoint: "entrypoint:web", depth: 1 })),
    lit(["entrypoint:web", row("web", "parent"), row("web", "child"), "service:c"]),
  );
});

test("a trace lights each hop's entrypoint, routers on it and service", () => {
  const traced = {
    hops: [
      { entryPoint: "entrypoint:lan", outcome: "redirected" },
      { entryPoint: "entrypoint:web", outcome: "routed", routers: [{ router: "router:parent" }, { router: "router:child" }], service: "service:c" },
    ],
  };

  assert.deepEqual(
    sorted(selectTrace(traced)),
    lit(["entrypoint:lan", "entrypoint:web", row("web", "parent"), row("web", "child"), "service:c"]),
  );
});

const edgesOf = (selection: Selection): readonly string[] => [...selection.edges].toSorted();

const chainOf = (keys: readonly string[]): readonly string[] => keys.slice(1).map((key, i) => edgeKey(keys[i] ?? "", key));

test("a row lights the edges along its path: entrypoint to parent to child to service", () => {
  assert.deepEqual(
    edgesOf(selectRow(modelOf(family), { router: "router:child", entryPoint: "entrypoint:web", depth: 1 })),
    chainOf(["entrypoint:web", row("web", "parent"), row("web", "child"), "service:c"]).toSorted(),
  );
});

// Both entrypoints are lit, but no way runs from one to the other.
test("a host on two entrypoints doesn't light an edge between them", () => {
  assert.deepEqual(
    edgesOf(selectHosts(modelOf(graph), ["app.example"])),
    [...chainOf(["entrypoint:web", row("web", "app"), "service:app"]), ...chainOf(["entrypoint:lan", row("lan", "app"), "service:app"])].toSorted(),
  );
});

test("a trace lights the redirect from one hop's entrypoint to the next", () => {
  const traced = {
    hops: [
      { entryPoint: "entrypoint:lan", outcome: "redirected" },
      { entryPoint: "entrypoint:web", outcome: "routed", routers: [{ router: "router:app" }], service: "service:app" },
    ],
  };

  assert.deepEqual(edgesOf(selectTrace(traced)), chainOf(["entrypoint:lan", "entrypoint:web", row("web", "app"), "service:app"]).toSorted());
});

// Go may name a node the graph doesn't list: nothing lit, so nothing dimmed.
test("a node the graph doesn't list selects nothing", () => {
  assert.deepEqual(
    ["service:gone", "entrypoint:gone", "router:gone"].map((id) => sorted(selectNode(modelOf(graph), id))),
    [lit([]), lit([]), lit([])],
  );
});

test("the host a step away from the first selected one stays within the hosts shown, the first when none is", () => {
  const shown = ["a", "b", "c"];

  assert.deepEqual(
    [hostAfter(shown, ["b"], 1), hostAfter(shown, ["b", "c"], -1), hostAfter(shown, ["c"], 1), hostAfter(shown, ["a"], -1)],
    ["c", "a", "c", "a"],
  );
  assert.deepEqual([hostAfter(shown, [], -1), hostAfter(shown, ["hidden"], 1), hostAfter([], [], 1)], ["a", "a", undefined]);
});

test("a selection that lights a placeholder service asks for its explanation", () => {
  const model = modelOf({ nodes: [{ ...service("noop@internal"), placeholder: true }, service("app")], edges: [] });

  assert.equal(selectsPlaceholder(model, selectNode(model, "service:noop@internal")), true);
  assert.equal(selectsPlaceholder(model, selectNode(model, "service:app")), false);
});
