import assert from "node:assert/strict";
import { test } from "node:test";

import { tabAfter } from "./tabs.ts";

// The ARIA tabs pattern: arrows move through the tabs and wrap, Home and End jump.
test("tabAfter moves with the arrow keys, wrapping, and jumps with Home and End", () => {
  const moves = [
    ["ArrowRight", 0],
    ["ArrowRight", 2],
    ["ArrowLeft", 0],
    ["Home", 2],
    ["End", 0],
  ] as const;

  assert.deepEqual(
    moves.map(([key, from]) => tabAfter(3, from, key)),
    [1, 0, 2, 0, 2],
  );
});

test("tabAfter ignores other keys", () => {
  assert.equal(tabAfter(3, 1, "Enter"), undefined);
});
