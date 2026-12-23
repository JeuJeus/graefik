import assert from "node:assert/strict";
import { test } from "node:test";

import { heightAfterTap, settledHeight } from "./sheet.ts";

const heights = { hidden: 40, default: 336, full: 740 };

// Let go, the sheet snaps to the height nearest to where it was dragged.
test("settledHeight snaps a dragged sheet to the nearest of its heights", () => {
  assert.deepEqual(
    [10, 150, 200, 336, 520, 560, 900].map((draggedTo) => settledHeight(heights, draggedTo)),
    ["hidden", "hidden", "default", "default", "default", "full", "full"],
  );
});

// A tap on the handle switches between default and full; a hidden sheet opens to default.
test("heightAfterTap switches between default and full and opens a hidden sheet to default", () => {
  assert.deepEqual((["hidden", "default", "full"] as const).map(heightAfterTap), ["default", "full", "default"]);
});
