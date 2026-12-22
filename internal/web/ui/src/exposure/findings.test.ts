import assert from "node:assert/strict";
import { test } from "node:test";

import { findingGroups, findingItems, findingTone } from "./findings.ts";
import type { FindingJSON, GraphJSON, LevelJSON, NodeJSON, WayGuardJSON } from "../model/graph.ts";
import { modelOf } from "../model/model.ts";

const graphWith = (findings: readonly FindingJSON[]): GraphJSON => ({
  nodes: [{ id: "router:app@file", kind: "router", name: "app@file" }],
  edges: [],
  findings,
});

// The node id stays with the item, so the panel can select the node in the graph.
test("findings come errors first, then warnings, then notes, each naming its node", () => {
  const items = findingItems(
    modelOf(
      graphWith([
        { level: "note", node: "router:app@file", title: "A note", detail: "why" },
        { level: "error", node: "router:app@file", title: "An error" },
        { level: "warning", node: "router:gone@file", title: "A warning" },
      ]),
    ),
  );

  assert.deepEqual(items, [
    { level: "error", title: "An error", node: "router:app@file", subject: "app@file", detail: "" },
    { level: "warning", title: "A warning", node: "router:gone@file", subject: "gone@file", detail: "" },
    { level: "note", title: "A note", node: "router:app@file", subject: "app@file", detail: "why" },
  ]);
});

// The level becomes a class: only known values (defense in depth: parseGraphJSON lets
// through only the generated levels; the cast forges another).
test("a finding of an unknown level comes last, without a level", () => {
  const items = findingItems(
    modelOf(
      graphWith([
        { level: "<b>" as LevelJSON, node: "router:app@file", title: "Odd" },
        { level: "note", node: "router:app@file", title: "A note" },
      ]),
    ),
  );

  assert.deepEqual(
    items.map((item) => [item.title, item.level]),
    [
      ["A note", "note"],
      ["Odd", undefined],
    ],
  );
});

// A router on the public entrypoint web, guarded as given there.
const routerOn = (name: string, guard: WayGuardJSON): NodeJSON => ({
  id: `router:${name}`,
  kind: "router",
  name,
  status: "enabled",
  hosts: [`${name}.example`],
  ways: [{ entryPoint: "entrypoint:web", guard }],
});

const exposed: GraphJSON = {
  nodes: [{ id: "entrypoint:web", kind: "entrypoint", name: "web", zone: "public" }, routerOn("open", "none"), routerOn("guarded", "login")],
  edges: [
    { from: "entrypoint:web", to: "router:open" },
    { from: "entrypoint:web", to: "router:guarded" },
  ],
  findings: [
    { level: "note", node: "router:open", title: "Public router without login" },
    { level: "note", node: "router:guarded", title: "A note" },
    { level: "error", node: "service:spare", title: "An error" },
    { level: "note", node: "service:spare", title: "Unused" },
  ],
};

// The panel and the graph agree: a note about a red row is red, yet the level never softens.
test("a finding takes the colour of the row it describes when that is more severe than its level", () => {
  const model = modelOf(exposed);

  assert.deepEqual(
    findingItems(model).map((item) => [item.title, findingTone(model, item)]),
    [
      ["An error", "danger"],
      ["Public router without login", "danger"],
      ["A note", "note"],
      ["Unused", "note"],
    ],
  );
});

// Seven routers without a login are one line to read, not seven; the level order holds.
test("findings of one level and title form a group, in the list's order, toned by its most severe member", () => {
  const graph: GraphJSON = {
    ...exposed,
    findings: [
      { level: "note", node: "router:guarded", title: "Public router without login" },
      { level: "error", node: "service:spare", title: "An error" },
      { level: "note", node: "router:open", title: "Public router without login" },
      { level: "note", node: "service:spare", title: "Unused" },
    ],
  };
  const model = modelOf(graph);

  assert.deepEqual(
    findingGroups(model, findingItems(model)).map((group) => [group.level, group.title, group.tone, group.items.map((item) => item.subject)]),
    [
      ["error", "An error", "danger", ["spare"]],
      ["note", "Public router without login", "danger", ["guarded", "open"]],
      ["note", "Unused", "note", ["spare"]],
    ],
  );
});
