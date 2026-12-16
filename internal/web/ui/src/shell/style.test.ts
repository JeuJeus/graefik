import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

import { knownClasses } from "../model/graph.ts";

test("every class a node can get has a style", async () => {
  const stylesheet = await readFile(new URL("../../style.css", import.meta.url), "utf8");

  assert.deepEqual([...knownClasses].filter((c) => !stylesheet.includes(`.node.${c} `)), []);
});

const stylesheetUrl = new URL("../../style.css", import.meta.url);

test("a focused box stays fully visible when a selection or the filter fades it", async () => {
  assert.match(await readFile(stylesheetUrl, "utf8"), /#nodes \.node:focus-visible\s*\{[^}]*opacity:\s*1/);
});

test("placeholders use the muted ink, readable on both themes", async () => {
  assert.match(await readFile(stylesheetUrl, "utf8"), /::placeholder\s*\{[^}]*color:\s*var\(--muted\)/);
});

test("only what is absent, disabled or unused is dashed: a gate of another role is solid, an unknown reach dotted", async () => {
  const stylesheet = await readFile(stylesheetUrl, "utf8");

  assert.doesNotMatch(stylesheet, /role-other[^{]*\{[^}]*dash/);
  assert.match(stylesheet, /\.node\.zone-unknown > rect:first-child \{[^}]*stroke-dasharray: 1 3/);
});

test("a zone band lies behind the graph: it takes no clicks, and each zone has its own look", async () => {
  const stylesheet = await readFile(stylesheetUrl, "utf8");

  assert.match(stylesheet, /\.band\s*\{[^}]*pointer-events:\s*none/);
  assert.match(stylesheet, /\.band-label text\s*\{[^}]*paint-order:\s*stroke/);
  ["public", "lan", "unknown"].forEach((zone) => {
    assert.match(stylesheet, new RegExp(`\\.band\\.zone-${zone} > rect`));
  });
});
