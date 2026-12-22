import assert from "node:assert/strict";
import { test } from "node:test";

import type { GraphJSON, NodeJSON } from "../model/graph.ts";
import { nodeOf, texts, web } from "./scene.test-helper.ts";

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

test("an entrypoint box whose middlewares do not fit names the first ones and counts the rest", () => {
  const busy: NodeJSON = { id: "entrypoint:busy", kind: "entrypoint", name: "busy", zone: "public", middlewares: ["allow@file", "auth@file", "headers@file", "compress@file"] };

  const [, , middlewares = ""] = texts(nodeOf({ nodes: [busy], edges: [] }, busy.id));

  assert.equal(middlewares, "allow@file, +3");
});

test("an entrypoint box is named by everything it shows, its middlewares in full", () => {
  const busy: NodeJSON = { id: "entrypoint:busy", kind: "entrypoint", name: "busy", address: ":80", zone: "public", middlewares: ["allow@file", "auth@file", "headers@file", "compress@file"] };

  assert.equal(nodeOf({ nodes: [busy], edges: [] }, busy.id).label, "busy :80, Internet, allow@file, auth@file, headers@file, compress@file");
});
