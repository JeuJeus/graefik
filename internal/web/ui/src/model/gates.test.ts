import assert from "node:assert/strict";
import { test } from "node:test";

import { entryPointGates, gates, riskOf } from "./gates.ts";
import type { CheckJSON, FindingJSON, GraphJSON, LevelJSON, NodeJSON, ZoneJSON } from "./graph.ts";
import { modelOf } from "./model.ts";
import type { Row } from "./rows.ts";

const entrypoint = (name: string, zone: ZoneJSON): NodeJSON => ({ id: `entrypoint:${name}`, kind: "entrypoint", name, zone });

const app = (fields: Partial<NodeJSON>): NodeJSON => ({ id: "router:app@file", kind: "router", name: "app@file", ...fields });

const graphWith = (router: NodeJSON, fields: Partial<GraphJSON> = {}): GraphJSON => ({
  nodes: [entrypoint("web", "public"), entrypoint("lan", "lan"), entrypoint("metrics", "unknown"), router],
  edges: [],
  middlewares: [
    { name: "auth@file", type: "basicauth", role: "login" },
    { name: "lan-allow@file", type: "ipallowlist", role: "allow" },
    { name: "headers@file", type: "headers", role: "other" },
  ],
  ...fields,
});

const rowOn = (entryPointName: string): Row => ({ router: "router:app@file", entryPoint: `entrypoint:${entryPointName}`, depth: 0 });

const labelsAndClasses = (graph: GraphJSON, row: Row): readonly string[] =>
  gates(modelOf(graph), row).map((gate) => `${gate.label} [${gate.classes.join(" ")}]`);

test("a row's gates are the router's own middlewares by role, without their provider", () => {
  const router = app({
    middlewares: ["lan-allow@file", "auth@file", "headers@file"],
    entryPointMiddlewares: 1,
    ways: [{ entryPoint: "entrypoint:web", guard: "login" }],
  });

  assert.deepEqual(labelsAndClasses(graphWith(router), rowOn("web")), ["auth [role-login]", "headers [role-other]"]);
});

// The entrypoint already runs it: the router's copy runs a second time.
test("a gate the entrypoint already runs is marked as running twice", () => {
  const router = app({
    middlewares: ["lan-allow@file", "lan-allow@file"],
    entryPointMiddlewares: 1,
    ways: [{ entryPoint: "entrypoint:lan", guard: "none" }],
  });

  assert.deepEqual(labelsAndClasses(graphWith(router), rowOn("lan")), ["lan-allow [role-allow twice]", "no login [gap]"]);
});

// The panel shows a way's whole chain: what the entrypoint runs first, badged.
test("a row's entrypoint gates are the middlewares the entrypoint runs first, marked ep", () => {
  const router = app({ middlewares: ["lan-allow@file", "auth@file"], entryPointMiddlewares: 1 });

  assert.deepEqual(
    entryPointGates(modelOf(graphWith(router)), rowOn("lan")).map((gate) => `${gate.label} [${gate.classes.join(" ")}]`),
    ["lan-allow [role-allow ep]"],
  );
});

test("a middleware Traefik doesn't list is a missing gate", () => {
  const router = app({ middlewares: ["gone@file"], ways: [{ entryPoint: "entrypoint:lan", guard: "none" }] });

  assert.deepEqual(labelsAndClasses(graphWith(router), rowOn("lan")), ["gone [role-missing]", "no login [gap]"]);
});

test("a row that serves without a login shows the gap, in danger on a public entrypoint", () => {
  const router = app({ ways: [{ entryPoint: "entrypoint:web", guard: "none" }, { entryPoint: "entrypoint:lan", guard: "none" }] });

  assert.deepEqual(
    [labelsAndClasses(graphWith(router), rowOn("web")), labelsAndClasses(graphWith(router), rowOn("lan"))],
    [["no login [gap gap-danger]"], ["no login [gap]"]],
  );
});

// The chip's colour is the row's: a bypass makes a LAN row red, and its chip with it.
test("a row in danger for a bypass shows its gap in danger too", () => {
  const router = app({ ways: [{ entryPoint: "entrypoint:lan", guard: "none" }] });

  assert.deepEqual(labelsAndClasses(graphWith(router, { findings: [finding("login-elsewhere", "note")] }), rowOn("lan")), [
    "no login [gap gap-danger]",
  ]);
});

// A redirect guards the way; a router without a way here serves nothing.
test("a row redirected before its router, or without a way in there, shows no gap", () => {
  const router = app({ ways: [{ entryPoint: "entrypoint:web", guard: "redirect" }] });

  assert.deepEqual([labelsAndClasses(graphWith(router), rowOn("web")), gates(modelOf(graphWith(router)), rowOn("lan"))], [["redirected [role-redirect]"], []]);
});

// The entrypoint's redirect shows nowhere else on the row; a redirect middleware already does.
test("a row redirected by its own middleware shows only that middleware", () => {
  const router = app({ middlewares: ["to-https@file"], ways: [{ entryPoint: "entrypoint:web", guard: "redirect" }] });
  const graph = graphWith(router, { middlewares: [{ name: "to-https@file", type: "redirectscheme", role: "redirect" }] });

  assert.deepEqual(labelsAndClasses(graph, rowOn("web")), ["to-https [role-redirect]"]);
});

const finding = (check: CheckJSON, level: LevelJSON): FindingJSON => ({
  check,
  level,
  node: "router:app@file",
  title: "t",
});

test("a row is in danger when it serves without a login on a public entrypoint", () => {
  const router = app({ ways: [{ entryPoint: "entrypoint:web", guard: "none" }, { entryPoint: "entrypoint:lan", guard: "none" }] });

  assert.deepEqual([riskOf(modelOf(graphWith(router)), rowOn("web")), riskOf(modelOf(graphWith(router)), rowOn("lan"))], ["danger", undefined]);
});

test("a row is in danger when its router's login can be bypassed", () => {
  const router = app({ ways: [{ entryPoint: "entrypoint:lan", guard: "login" }] });

  assert.deepEqual(
    (["login-elsewhere", "before-login"] as const).map((check) =>
      riskOf(modelOf(graphWith(router, { findings: [finding(check, "note")] })), rowOn("lan")),
    ),
    ["danger", "danger"],
  );
});

test("a row needs a look when it serves without a login on an unknown-zone entrypoint, or has a warning", () => {
  const router = app({ ways: [{ entryPoint: "entrypoint:metrics", guard: "none" }, { entryPoint: "entrypoint:lan", guard: "login" }] });

  assert.deepEqual(
    [
      riskOf(modelOf(graphWith(router)), rowOn("metrics")),
      riskOf(modelOf(graphWith(router, { findings: [finding("runs-twice", "warning")] })), rowOn("lan")),
      riskOf(modelOf(graphWith(router, { findings: [finding("status", "error")] })), rowOn("lan")),
      riskOf(modelOf(graphWith(router, { findings: [finding("public-without-login", "note")] })), rowOn("lan")),
    ],
    ["warn", "warn", "warn", undefined],
  );
});
