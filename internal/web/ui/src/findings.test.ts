import assert from "node:assert/strict";
import { test } from "node:test";

import { findingItems } from "./findings.ts";
import type { FindingJSON, GraphJSON } from "./graph.ts";

const graphWith = (findings: readonly FindingJSON[]): GraphJSON => ({
  nodes: [{ id: "router:app@file", kind: "router", name: "app@file" }],
  edges: [],
  findings,
});

// The node id stays with the item, so the panel can select the node in the graph.
test("findings come errors first, then warnings, then notes, each naming its node", () => {
  const items = findingItems(
    graphWith([
      { level: "note", node: "router:app@file", title: "A note", detail: "why" },
      { level: "error", node: "router:app@file", title: "An error" },
      { level: "warning", node: "router:gone@file", title: "A warning" },
    ]),
  );

  assert.deepEqual(items, [
    { level: "error", title: "An error", node: "router:app@file", subject: "app@file", detail: "" },
    { level: "warning", title: "A warning", node: "router:gone@file", subject: "gone@file", detail: "" },
    { level: "note", title: "A note", node: "router:app@file", subject: "app@file", detail: "why" },
  ]);
});

// The level becomes a class: only known values (the server sends no others today).
test("a finding of an unknown level comes last, without a level", () => {
  const items = findingItems(
    graphWith([
      { level: "<b>", node: "router:app@file", title: "Odd" },
      { level: "note", node: "router:app@file", title: "A note" },
    ]),
  );

  assert.deepEqual(
    items.map((item) => [item.title, item.level]),
    [
      ["A note", "note"],
      ["Odd", undefined],
    ],
  );
});
