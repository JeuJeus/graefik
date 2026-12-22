import assert from "node:assert/strict";
import { test } from "node:test";

import type { FindingJSON, GraphJSON, NodeJSON, WayGuardJSON, WayJSON, ZoneJSON } from "../model/graph.ts";
import { summary } from "./summary.ts";
import { modelOf } from "../model/model.ts";

const entrypoint = (name: string, zone: ZoneJSON): NodeJSON => ({ id: `entrypoint:${name}`, kind: "entrypoint", name, zone });

// A router serving host on the entrypoint "on", guarded as given.
const router = (host: string, on: string, guard: WayGuardJSON): NodeJSON => ({
  id: `router:${host}`,
  kind: "router",
  name: host,
  status: "enabled",
  hosts: [host],
  ways: [{ entryPoint: `entrypoint:${on}`, guard } satisfies WayJSON],
});

const graphOf = (routers: readonly NodeJSON[], findings: readonly FindingJSON[] = []): GraphJSON => ({
  nodes: [entrypoint("web", "public"), entrypoint("lan", "lan"), entrypoint("spare", "unknown"), ...routers],
  edges: routers.flatMap((node) => (node.ways ?? []).map((way) => ({ from: way.entryPoint, to: node.id }))),
  findings,
});

test("names the hosts reachable from the Internet, those without a login as the alarm, and the findings", () => {
  const graph = graphOf(
    [router("open.example", "web", "none"), router("guarded.example", "web", "login"), router("inside.example", "lan", "none")],
    [{ level: "note", node: "router:open.example", title: "A" }, { level: "warning", node: "router:inside.example", title: "B" }],
  );

  assert.deepEqual(summary(modelOf(graph)), {
    lead: "2 hosts reachable from the internet, ",
    alarm: "1 without a login",
    tail: ". 2 findings.",
  });
});

// A redirect stops the request before it reaches anything: the host isn't served there.
test("doesn't count a host whose only way in from the Internet redirects first", () => {
  const graph = graphOf([router("moved.example", "web", "redirect"), router("open.example", "web", "none")]);

  assert.deepEqual(summary(modelOf(graph)), { lead: "1 host reachable from the internet, ", alarm: "1 without a login", tail: ". 0 findings." });
});

test("doesn't count a host of unknown reach whose only way there redirects first", () => {
  assert.equal(summary(modelOf(graphOf([router("moved.example", "spare", "redirect")]))).tail, ". 0 findings.");
});

// Without public entrypoints configured, "0 reachable from the internet" alone would read as all clear.
test("adds the hosts of unknown reach not already counted as reachable from the Internet", () => {
  const graph = graphOf([
    router("spare.example", "spare", "none"),
    { ...router("both.example", "web", "login"), ways: [{ entryPoint: "entrypoint:web", guard: "login" }, { entryPoint: "entrypoint:spare", guard: "none" }] },
  ]);

  assert.equal(summary(modelOf(graph)).tail, "; 1 of unknown reach. 0 findings.");
});

test("leaves out the unknown reach when no host has it", () => {
  assert.equal(summary(modelOf(graphOf([router("inside.example", "lan", "none")]))).tail, ". 0 findings.");
});

test("says host and finding for one of them", () => {
  const graph = graphOf([router("open.example", "web", "none")], [{ level: "note", node: "router:open.example", title: "A" }]);

  assert.deepEqual(summary(modelOf(graph)), { lead: "1 host reachable from the internet, ", alarm: "1 without a login", tail: ". 1 finding." });
});

// Red is the alarm; none to raise at zero.
test("no host without a login is said plainly, not as the alarm", () => {
  const graph = graphOf([router("guarded.example", "web", "login")]);

  assert.deepEqual(summary(modelOf(graph)), { lead: "1 host reachable from the internet, 0 without a login", alarm: "", tail: ". 0 findings." });
});
