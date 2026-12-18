import assert from "node:assert/strict";
import { test } from "node:test";

import { toConcatList, usageFrames } from "./usage.ts";

const totalSeconds = usageFrames.reduce((sum, frame) => sum + frame.seconds, 0);

test("the GIF lasts about 10 to 15 seconds", () => {
  assert.ok(totalSeconds >= 10 && totalSeconds <= 15, `lasts ${String(totalSeconds)} s`);
});

test("it tours the at-risk filter, a router, a host card, a trace, the tabs and the light theme, in this order", () => {
  assert.deepEqual(
    usageFrames.map((frame) => frame.step),
    ["overview", "at-risk-only", "router-selected", "host-card", "trace-result", "lanes-tab", "light-theme", "overview-again"],
  );
});

test("it ends where it began, so the loop has no jump: the last frame must look like the first", () => {
  assert.equal(usageFrames[0]?.step, "overview");
  assert.equal(usageFrames.at(-1)?.step, "overview-again");
});

test("every frame has its own file, numbered in the order shown", () => {
  assert.deepEqual(
    usageFrames.map((frame) => frame.fileName),
    Array.from({ length: usageFrames.length }, (_, index) => `usage-${String(index + 1)}.png`),
  );
});

const fileLine = (fileName: string | undefined): string => `file '${fileName ?? ""}'`;

test("the list for ffmpeg names each file with its duration, the last file again so its duration counts", () => {
  const list = toConcatList(usageFrames).split("\n");

  assert.equal(list[0], fileLine(usageFrames[0]?.fileName));
  assert.equal(list[1], `duration ${String(usageFrames[0]?.seconds)}`);
  assert.equal(list.at(-1), fileLine(usageFrames.at(-1)?.fileName));
});
