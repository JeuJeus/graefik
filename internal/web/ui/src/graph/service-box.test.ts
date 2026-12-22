import assert from "node:assert/strict";
import { test } from "node:test";

import type { GraphJSON, NodeJSON } from "../model/graph.ts";
import { appService, chain, nodeOf, texts } from "./scene.test-helper.ts";

test("a service box shows its name", () => {
  assert.deepEqual(texts(nodeOf(chain, "service:app@docker")), ["app@docker"]);
});

test("a service no router uses is classed unused and says so", () => {
  const graph: GraphJSON = { ...chain, nodes: [...chain.nodes, { id: "service:old@file", kind: "service", name: "old@file" }] };

  const [used, unused] = [nodeOf(graph, appService.id), nodeOf(graph, "service:old@file")];

  assert.deepEqual([used.classes, unused.classes], [["service"], ["service", "unused"]]);
  assert.deepEqual(texts(unused), ["old@file", "unused"]);
});

test("a placeholder service is classed and named as one", () => {
  const noop: NodeJSON = { id: "service:noop@internal", kind: "service", name: "noop@internal", placeholder: true };

  const drawn = nodeOf({ nodes: [noop], edges: [{ from: "router:redirect", to: noop.id }] }, noop.id);

  assert.deepEqual(drawn.classes, ["service", "placeholder"]);
  assert.equal(drawn.label, "noop@internal, placeholder");
});

test("a name stops short of the help bubble in its box", () => {
  const long = "a-very-long-service-name-that-no-box-can-hold@docker";
  const service: NodeJSON = { id: `service:${long}`, kind: "service", name: long };
  const nameIn = (findings: GraphJSON["findings"]) => texts(nodeOf({ nodes: [service], edges: [], findings: findings ?? [] }, service.id))[0] ?? "";

  const explained = nameIn([{ check: "unused-service", level: "note", node: service.id, title: "unused", detail: "why" }]);

  assert.ok(explained.length < nameIn([]).length, explained);
});
