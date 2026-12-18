import assert from "node:assert/strict";
import { test } from "node:test";

import { toFfmpegInputs, toFilterGraph, usageFrames } from "./usage.ts";

const totalSeconds = usageFrames.reduce((sum, frame) => sum + frame.seconds, 0);

test("the GIF lasts about 10 to 15 seconds", () => {
  assert.ok(totalSeconds >= 10 && totalSeconds <= 15, `lasts ${String(totalSeconds)} s`);
});

test("it tours the at-risk filter, a router, a host card, a trace, the tabs and the light theme, changing one thing at a time, in this order", () => {
  assert.deepEqual(
    usageFrames.map((frame) => frame.step),
    ["overview", "at-risk-only", "router-selected", "host-card", "trace-result", "lanes-tab", "selection-cleared", "exposure-tab", "light-theme", "overview-again"],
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

const fade = 0.4;
const sumOfSeconds = (frames: typeof usageFrames): number => frames.reduce((sum, frame) => sum + frame.seconds, 0);

test("ffmpeg gets every frame as a looped image, long enough to fade into the next one, the last as long as it is shown", () => {
  const inputs = toFfmpegInputs(usageFrames, fade);
  const clipSeconds = usageFrames.map((frame, index) => (index === usageFrames.length - 1 ? frame.seconds : frame.seconds + fade));

  assert.deepEqual(
    inputs,
    usageFrames.flatMap((frame, index) => ["-loop", "1", "-t", String(clipSeconds[index]), "-i", frame.fileName]),
  );
});

test("each frame fades into the next one when the time of those before it has passed", () => {
  const graph = toFilterGraph(usageFrames, fade);
  const offsets = [...graph.matchAll(/xfade=transition=fade:duration=0\.4:offset=([\d.]+)/g)].map((match) => Number(match[1]));

  assert.deepEqual(
    offsets,
    usageFrames.slice(1).map((_, index) => sumOfSeconds(usageFrames.slice(0, index + 1))),
  );
});
