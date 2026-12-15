import assert from "node:assert/strict";
import { test } from "node:test";

import { untangled } from "./order.ts";

test("neighbours swap until their links cross least", () => {
  const boxes = [{ links: [30] }, { links: [20] }, { links: [10] }];

  assert.deepEqual(untangled(boxes), [{ links: [10] }, { links: [20] }, { links: [30] }]);
});

// Each round moves a box at most one place: the worst order takes as many rounds as there are boxes.
test("boxes in the worst order are untangled without running out of stack", () => {
  const count = 20_000;
  const boxes = Array.from({ length: count }, (_, i) => ({ links: [count - i] }));

  assert.doesNotThrow(() => untangled(boxes));
});
