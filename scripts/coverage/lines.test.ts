import assert from "node:assert/strict";
import { test } from "node:test";

import { lineCounts } from "./lines.ts";

// The generated script is the original with types erased, so line n of the
// source is line n of the original (the lookup says so).
const sameLine = (line: number): number => line;

test("a line counts as often as the innermost V8 range around its code", () => {
  const source = "const a = 1;\nif (a) {\n  run();\n}\n";
  const ranges = [
    { startOffset: 0, endOffset: source.length, count: 1 },
    { startOffset: 20, endOffset: 31, count: 0 }, // the if block up to its closing brace
  ];

  const counts = lineCounts({ source, ranges }, sameLine);

  assert.deepEqual([...counts], [[1, 1], [2, 1], [3, 0], [4, 1]]);
});

test("lines that leave no original line behind are no code", () => {
  const source = "// note\nrun();\n";
  const ranges = [{ startOffset: 0, endOffset: source.length, count: 3 }];

  const counts = lineCounts({ source, ranges }, (line) => (line === 1 ? undefined : line));

  assert.deepEqual([...counts], [[2, 3]]);
});

test("an original line that became several generated lines counts the least of them", () => {
  const source = "a();\nb();\n";
  const ranges = [
    { startOffset: 0, endOffset: source.length, count: 2 },
    { startOffset: 5, endOffset: 10, count: 0 },
  ];

  const counts = lineCounts({ source, ranges }, () => 7);

  assert.deepEqual([...counts], [[7, 0]]);
});
