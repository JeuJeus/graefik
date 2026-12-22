import assert from "node:assert/strict";
import { test } from "node:test";

import type { NodeJSON } from "../model/graph.ts";
import { app, appService, chain, guarded, nodeOf, texts, web } from "./scene.test-helper.ts";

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

test("a row is classed by its risk", () => {
  assert.ok(nodeOf(guarded, app.id).classes.includes("risk-danger"));
  assert.ok(!nodeOf(chain, app.id).classes.some((name) => name.startsWith("risk-")));
});

test("a router row is named by what it shows, its id and gates; the router's name is its description", () => {
  const row = nodeOf(chain, "router:app@docker");

  assert.equal(row.label, "app.example/api");
  assert.equal(row.description, "app@docker");
});
