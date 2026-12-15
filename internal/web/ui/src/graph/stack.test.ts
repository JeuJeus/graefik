import assert from "node:assert/strict";
import { test } from "node:test";

import { stacked } from "./stack.ts";

test("a box sits where it wants when nothing crowds it", () => {
  assert.deepEqual(stacked([{ tops: [0], space: 10 }, { tops: [50], space: 10 }]), [0, 50]);
});
