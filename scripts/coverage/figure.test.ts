import assert from "node:assert/strict";
import { test } from "node:test";

import { type FileCounts, mergeRuns, countLines } from "./figure.ts";

const file = (entries: readonly (readonly [number, number])[]): ReadonlyMap<number, number> => new Map(entries);

test("a line ran if any browser run executed it", () => {
  const first: FileCounts = new Map([["a.ts", file([[1, 0], [2, 0]])]]);
  const second: FileCounts = new Map([["a.ts", file([[1, 4], [2, 0]])]]);

  const merged = mergeRuns([first, second]);

  assert.deepEqual([...(merged.get("a.ts") ?? [])], [[1, 4], [2, 0]]);
});

test("the figure counts a line as covered when the browser or the unit tests ran it", () => {
  const browser: FileCounts = new Map([["a.ts", file([[1, 5], [2, 0], [3, 0], [4, 0]])]]);
  const unit = new Map([["a.ts", new Set([3])]]);

  const figure = countLines(browser, unit);

  assert.deepEqual(figure, { covered: 2, total: 4 });
});

test("a file no test loaded still counts its lines", () => {
  const browser: FileCounts = new Map([["never.ts", file([[1, 0], [2, 0]])]]);

  assert.deepEqual(countLines(browser, new Map()), { covered: 0, total: 2 });
});
