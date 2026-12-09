import assert from "node:assert/strict";
import { test } from "node:test";

import { fit, panBy, zoomAt } from "./viewport.ts";

const container = { width: 880, height: 480 };

test("fit centres the drawing and scales it to fill the container inside the padding", () => {
  const view = fit({ x: -800, y: -400, width: 1600, height: 800 }, container);

  assert.deepEqual(view, { x: 440, y: 240, scale: 0.5 });
});

// Fit would blow up a small graph's nodes; a lone node has no extent at all.
test("fit zooms in no further than one and a half times", () => {
  const views = [
    fit({ x: -50, y: -50, width: 100, height: 100 }, container),
    fit({ x: 10, y: 20, width: 0, height: 0 }, container),
  ];

  assert.deepEqual(views, [
    { x: 440, y: 240, scale: 1.5 },
    { x: 425, y: 210, scale: 1.5 },
  ]);
});

// A hidden container measures 0 × 0: the view must stay usable once it shows.
test("fit keeps a positive, finite scale in a container smaller than the padding", () => {
  const views = [
    fit({ x: 0, y: 0, width: 100, height: 100 }, { width: 0, height: 0 }),
    fit({ x: 0, y: 0, width: 0, height: 0 }, { width: 80, height: 80 }),
  ];

  assert.ok(
    views.every((view) => view.scale > 0 && [view.x, view.y, view.scale].every(Number.isFinite)),
    JSON.stringify(views),
  );
});

// Zooming with the wheel or a pinch must not shift what is under the pointer.
test("zoomAt keeps the point under the pointer in place", () => {
  const view = zoomAt({ x: 100, y: 50, scale: 0.5 }, { x: 300, y: 250 }, 2);

  assert.deepEqual(view, { x: -100, y: -150, scale: 1 });
});

// Past the limits zooming stops, and the point under the pointer still stays put.
test("zoomAt stops at the scale limits", () => {
  const point = { x: 300, y: 250 };
  const views = [zoomAt({ x: 0, y: 0, scale: 1 }, point, 10), zoomAt({ x: 0, y: 0, scale: 0.02 }, point, 0.001)];

  assert.deepEqual(views, [
    { x: -150, y: -125, scale: 1.5 },
    { x: 150, y: 125, scale: 0.01 },
  ]);
});

test("panBy moves the drawing with the pointer, at any scale", () => {
  assert.deepEqual(panBy({ x: 100, y: 50, scale: 0.5 }, { x: -30, y: 20 }), { x: 70, y: 70, scale: 0.5 });
});
