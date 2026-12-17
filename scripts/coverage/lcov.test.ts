import assert from "node:assert/strict";
import { test } from "node:test";

import { coveredLines } from "./lcov.ts";

test("an lcov report gives the lines that ran, per file", () => {
  const report = ["TN:", "SF:/repo/a.ts", "DA:1,3", "DA:2,0", "DA:4,1", "end_of_record", "SF:/repo/b.ts", "DA:7,0", "end_of_record", ""].join("\n");

  const covered = coveredLines(report);

  assert.deepEqual([...covered.get("/repo/a.ts") ?? []], [1, 4]);
  assert.deepEqual([...covered.get("/repo/b.ts") ?? []], []);
});
