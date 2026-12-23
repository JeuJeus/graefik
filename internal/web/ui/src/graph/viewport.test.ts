import assert from "node:assert/strict";
import { test } from "node:test";

import { fit, focus, follow, panBy, reveal, tooltipAt, transformOf, wheelFactor, zoomAt } from "./viewport.ts";

const container = { width: 880, height: 480 };

test("fit centres the drawing and scales it to fill the container inside the padding", () => {
  const view = fit({ x: -800, y: -400, width: 1600, height: 800 }, container);

  assert.deepEqual(view, { x: 440, y: 240, scale: 0.5 });
});

// On a phone a fixed margin would waste a fifth of the width: it shrinks with the room, to 5 % of the width.
test("fit leaves a narrow container a margin of a twentieth of its width", () => {
  const view = fit({ x: 0, y: 0, width: 1000, height: 500 }, { width: 390, height: 663 });

  assert.ok(Math.abs(view.scale - 0.351) < 1e-9, String(view.scale));
  assert.ok(Math.abs(view.x - 19.5) < 1e-9, String(view.x));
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

test("transformOf is the SVG transform that applies the view", () => {
  assert.equal(transformOf({ x: 100, y: -50.5, scale: 0.5 }), "translate(100 -50.5) scale(0.5)");
});

// Scrolling down zooms out; a scroll back up undoes it exactly.
test("wheelFactor zooms out on scrolling down and back in by as much on scrolling up", () => {
  const [down, up] = [wheelFactor({ deltaY: 100, deltaMode: 0 }), wheelFactor({ deltaY: -100, deltaMode: 0 })];

  assert.ok(down < 1, `scrolling down zooms by ${String(down)}`);
  assert.equal(down * up, 1);
});

const view = { x: 100, y: 50, scale: 0.5 };

test("follow pans with a single pointer's movement", () => {
  assert.deepEqual(follow(view, [{ x: 10, y: 10 }], [{ x: 40, y: 0 }]), { x: 130, y: 40, scale: 0.5 });
});

// Pinch: the fingers spread twice as far apart around a midpoint that moves
// 10 px right; what was under the midpoint stays under it.
test("follow zooms with two pointers by their spread, around their midpoint", () => {
  const before = [
    { x: 290, y: 250 },
    { x: 310, y: 250 },
  ];
  const after = [
    { x: 290, y: 250 },
    { x: 330, y: 250 },
  ];

  assert.deepEqual(follow(view, before, after), { x: -90, y: -150, scale: 1 });
});

// Some mice and browsers scroll by lines (deltaMode 1), a few by pages (2):
// a notch must zoom about as much as a notch measured in pixels.
test("wheelFactor zooms as much for a scroll measured in lines or pages as in pixels", () => {
  const [pixels, lines, pages] = [
    wheelFactor({ deltaY: 100, deltaMode: 0 }),
    wheelFactor({ deltaY: 3, deltaMode: 1 }),
    wheelFactor({ deltaY: 0.125, deltaMode: 2 }),
  ];

  assert.ok(Math.abs(lines - pixels) < 0.05 && Math.abs(pages - pixels) < 0.05, JSON.stringify({ pixels, lines, pages }));
});

// Showing a selection keeps the zoom the user chose, unless the selection
// would not fit: then it zooms out, never in.
test("focus centres the boxes at the current scale, zooming out only when they would not fit", () => {
  const views = [
    focus({ x: 0, y: 0, scale: 0.5 }, { x: 100, y: 100, width: 200, height: 100 }, container),
    focus({ x: 0, y: 0, scale: 1 }, { x: 0, y: 0, width: 1600, height: 100 }, container),
  ];

  assert.deepEqual(views, [
    { x: 340, y: 165, scale: 0.5 },
    { x: 40, y: 215, scale: 0.5 },
  ]);
});

test("reveal leaves a view that already shows the box alone", () => {
  const view = { x: 0, y: 0, scale: 1 };

  assert.deepEqual(reveal(view, { x: 100, y: 100, width: 50, height: 20 }, container), view);
});

// Keyboard focus on a box beyond the edge: the view pans just far enough, keeping the scale.
test("reveal pans an off-screen box in by the least distance, inside the padding", () => {
  const view = { x: 0, y: 0, scale: 0.5 };

  assert.deepEqual(reveal(view, { x: 2000, y: -300, width: 100, height: 40 }, container), { x: -210, y: 190, scale: 0.5 });
});

test("a tooltip opens centred above its anchor, below it at the top, and stays inside the window", () => {
  const size = { width: 200, height: 80 };
  const window = { width: 400, height: 600 };
  const anchor = (x: number, y: number) => ({ x, y, width: 16, height: 16 });

  assert.deepEqual(tooltipAt(anchor(192, 300), size, window), { x: 100, y: 214 });
  assert.deepEqual(tooltipAt(anchor(192, 40), size, window), { x: 100, y: 62 });
  assert.deepEqual(tooltipAt(anchor(0, 300), size, window), { x: 8, y: 214 });
  assert.deepEqual(tooltipAt(anchor(380, 300), size, window), { x: 192, y: 214 });
  // Room neither above nor below: as low as it fits.
  assert.deepEqual(tooltipAt(anchor(192, 60), size, { width: 400, height: 150 }), { x: 100, y: 62 });
  assert.deepEqual(tooltipAt(anchor(192, 80), size, { width: 400, height: 150 }), { x: 100, y: 62 });
});
