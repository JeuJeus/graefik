import assert from "node:assert/strict";
import { test } from "node:test";

import { badgeOf } from "./badge.ts";

test("the badge shows the share of covered lines as a shields.io endpoint", () => {
  assert.deepEqual(badgeOf({ covered: 873, total: 1000 }), { schemaVersion: 1, label: "coverage TS", message: "87.3%", color: "green" });
});

test("the badge colour follows the figure like the Go badge's", () => {
  const colours = [95, 85, 75, 65, 40].map((covered) => badgeOf({ covered, total: 100 }).color);

  assert.deepEqual(colours, ["brightgreen", "green", "yellowgreen", "yellow", "red"]);
});
