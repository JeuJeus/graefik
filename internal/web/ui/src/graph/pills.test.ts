import assert from "node:assert/strict";
import { test } from "node:test";

import type { GraphJSON } from "../model/graph.ts";
import type { SceneNode } from "./scene.ts";
import { app, appService, guarded, nodeOf, texts, web } from "./scene.test-helper.ts";

const pillClassesOf = (node: SceneNode): readonly string[] =>
  node.parts.filter((part) => (part.attributes.class ?? "").startsWith("pill ")).map((part) => part.attributes.class ?? "");

test("a row draws its gates as pills at its right end, each with its text", () => {
  const row = nodeOf(guarded, app.id);

  assert.deepEqual(pillClassesOf(row), ["pill role-other", "pill gap gap-danger"]);
  assert.deepEqual(texts(row).slice(1), ["auth", "no login"]);
  const lastPill = row.parts.filter((part) => part.tag === "rect").at(-1)?.attributes ?? {};
  assert.ok(Number(lastPill.x) + Number(lastPill.width) <= Number(row.parts[0]?.attributes.width), "inside the row");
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
