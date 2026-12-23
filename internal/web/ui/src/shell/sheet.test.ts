import assert from "node:assert/strict";
import { test } from "node:test";

import { dragTo, heightAfterTap, settledHeight, toSheetHeight } from "./sheet.ts";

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

const drag = { startY: 500, startHeight: 336, heights, draggedTo: undefined };

// A tap wobbles a little; only a longer move drags, and then every move counts.
test("dragTo ignores the first few pixels, then follows the pointer", () => {
  assert.equal(dragTo(drag, 505).draggedTo, undefined);
  assert.equal(dragTo(drag, 540).draggedTo, 296);
  assert.equal(dragTo(dragTo(drag, 540), 503).draggedTo, 333);
});

test("dragTo keeps the sheet between hidden and full", () => {
  assert.deepEqual([dragTo(drag, 900).draggedTo, dragTo(drag, -900).draggedTo], [40, 740]);
});

test("toSheetHeight reads a known height and takes anything else as the default", () => {
  assert.deepEqual(["hidden", "full", "default", null, "tall"].map(toSheetHeight), ["hidden", "full", "default", "default", "default"]);
});
