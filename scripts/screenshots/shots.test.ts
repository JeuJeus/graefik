import assert from "node:assert/strict";
import { test } from "node:test";

import { type Shot, shots } from "./shots.ts";

test("every view is shot in light and dark, named after device, theme and view", () => {
  assert.deepEqual(shots.map((shot) => shot.fileName).toSorted(), [
    "desktop-darkmode-exposure.png",
    "desktop-darkmode-lanes.png",
    "desktop-darkmode-trace-shortcuts.png",
    "desktop-lightmode-exposure.png",
    "desktop-lightmode-lanes.png",
    "desktop-lightmode-trace-shortcuts.png",
    "mobile-darkmode.png",
    "mobile-lightmode.png",
    "tablet-darkmode.png",
    "tablet-lightmode.png",
  ]);
});

const deviceOf = (shot: Shot): string => shot.fileName.split("-")[0] ?? "";

test("the viewports reproduce the README's image sizes at twice the pixel density", () => {
  const pixelSizes = new Map(shots.map((shot) => [deviceOf(shot), `${String(shot.viewport.width * 2)}x${String(shot.viewport.height * 2)}`]));

  assert.deepEqual(Object.fromEntries(pixelSizes), { desktop: "3840x1968", tablet: "2266x1488", mobile: "786x1702" });
});

test("each shot shows the tab the README's image shows, the help dialog only on the keys image", () => {
  const shownBy = (device: string) => shots.filter((shot) => shot.fileName.startsWith(`${device}-darkmode`)).map((shot) => [shot.tab, shot.showsHelp]);

  assert.deepEqual(shownBy("desktop"), [["exposure", false], ["lanes", false], ["trace", true]]);
  assert.deepEqual([...shownBy("tablet"), ...shownBy("mobile")], [["lanes", false], ["exposure", false]]);
});

test("a shot's theme is the one its file name says", () => {
  assert.ok(shots.every((shot) => shot.fileName.includes(`-${shot.theme}mode`)));
});

test("tablet and phone are touch devices, as the README's images show (Legend instead of Keys)", () => {
  assert.deepEqual(Object.fromEntries(shots.map((shot) => [deviceOf(shot), shot.hasTouch])), { desktop: false, tablet: true, mobile: true });
});
