// Pure: where the drawing sits in the container. Screen = world × scale + (x, y).

export type Viewport = { readonly x: number; readonly y: number; readonly scale: number };
export type Box = { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
export type Point = { readonly x: number; readonly y: number };
export type Size = { readonly width: number; readonly height: number };

/** Where a box's middle is, top to bottom. */
export const centreY = (box: Box): number => box.y + box.height / 2;

// The margin around a fitted drawing: a twentieth of the width, at most 40 px,
// so a phone doesn't give a fifth of its width to it.
const maxPadding = 40;
const paddingShare = 0.05;
// Beyond this, nodes and labels would be blown up.
const maxScale = 1.5;
// Keeps the scale positive and finite, so the view can always be zoomed back.
const minScale = 0.01;
// A typical wheel notch scrolls 3 lines or 100 px.
const pixelsPerNotch = 100;
const linesPerNotch = 3;
// A notch zooms by e^0.2 ≈ 1.22, about a fifth.
const zoomExponentPerNotch = 0.2;
const wheelSensitivity = zoomExponentPerNotch / pixelsPerNotch;

/** The smallest box enclosing all the boxes; an empty one at the origin for none. */
export const boundsOf = (boxes: readonly Box[]): Box => {
  if (boxes.length === 0) return { x: 0, y: 0, width: 0, height: 0 };
  const left = Math.min(...boxes.map((box) => box.x));
  const top = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  const bottom = Math.max(...boxes.map((box) => box.y + box.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
};

/** The view that shows the whole drawing (its bounds) centred in the container. */
export const fit = (bounds: Box, container: Size): Viewport => centred(bounds, container, fittingScale(bounds, container));

/** The view that centres the boxes' bounds, zoomed out only as far as they need to fit. */
export const focus = (view: Viewport, bounds: Box, container: Size): Viewport =>
  centred(bounds, container, Math.min(view.scale, fittingScale(bounds, container)));

/** The view panned by the least distance that shows the box inside the padding; unchanged when it already shows. */
export const reveal = (view: Viewport, box: Box, container: Size): Viewport =>
  panBy(view, {
    x: shiftInto(box.x * view.scale + view.x, box.width * view.scale, widthOf(container)),
    y: shiftInto(box.y * view.scale + view.y, box.height * view.scale, heightOf(container)),
  });

// One direction of the container: its size and the padding kept inside it.
type Room = { readonly size: number; readonly padding: number };

const paddingOf = (container: Size): number => Math.min(maxPadding, container.width * paddingShare);

const widthOf = (container: Size): Room => ({ size: container.width, padding: paddingOf(container) });

const heightOf = (container: Size): Room => ({ size: container.height, padding: paddingOf(container) });

// How far an extent starting at `start` moves to lie within the room less its padding; the start wins when it cannot.
const shiftInto = (start: number, extent: number, { size, padding }: Room): number =>
  start < padding ? padding - start : start + extent > size - padding ? size - padding - start - extent : 0;

const centred = (bounds: Box, container: Size, scale: number): Viewport => ({
  x: container.width / 2 - (bounds.x + bounds.width / 2) * scale,
  y: container.height / 2 - (bounds.y + bounds.height / 2) * scale,
  scale,
});

const fittingScale = (bounds: Box, container: Size): number =>
  clampScale(Math.min(fitting(widthOf(container), bounds.width), fitting(heightOf(container), bounds.height)));

// The scale at which an extent fills the room inside the padding; no extent fits at any scale.
const fitting = ({ size, padding }: Room, extent: number): number => (extent > 0 ? (size - 2 * padding) / extent : maxScale);

const clampScale = (scale: number): number => Math.min(maxScale, Math.max(minScale, scale));

/** The view zoomed by factor around a point of the container. */
export const zoomAt = (view: Viewport, point: Point, factor: number): Viewport => {
  const scale = clampScale(view.scale * factor);
  const ratio = scale / view.scale;
  return { x: point.x - (point.x - view.x) * ratio, y: point.y - (point.y - view.y) * ratio, scale };
};

/** The view moved by a distance in container pixels. */
export const panBy = (view: Viewport, distance: Point): Viewport => ({
  x: view.x + distance.x,
  y: view.y + distance.y,
  scale: view.scale,
});

/** The SVG transform attribute that applies the view. */
export const transformOf = (view: Viewport): string =>
  `translate(${String(view.x)} ${String(view.y)}) scale(${String(view.scale)})`;

/** A wheel's vertical scroll and its unit, as in a WheelEvent. */
export type WheelDelta = { readonly deltaY: number; readonly deltaMode: number };

/** The zoom factor for a wheel's vertical scroll. */
export const wheelFactor = (wheel: WheelDelta): number =>
  Math.exp(-wheel.deltaY * (pixelsPerUnit[wheel.deltaMode] ?? 1) * wheelSensitivity);

// WheelEvent's DOM_DELTA_PIXEL, _LINE and _PAGE.
const pixelsPerLine = Math.round(pixelsPerNotch / linesPerNotch);
const pixelsPerPage = 800;
const pixelsPerUnit: readonly number[] = [1, pixelsPerLine, pixelsPerPage];

/** The view after the pointers on it moved from before to after (same pointers, same order). */
export const follow = (view: Viewport, before: readonly Point[], after: readonly Point[]): Viewport => {
  const [from, to] = [midpoint(before), midpoint(after)];
  return zoomAt(panBy(view, { x: to.x - from.x, y: to.y - from.y }), to, spreadRatio(before, after));
};

const midpoint = (points: readonly Point[]): Point => ({
  x: mean(points.map((point) => point.x)),
  y: mean(points.map((point) => point.y)),
});

const mean = (values: readonly number[]): number =>
  values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;

// How much farther apart the first two pointers are now; a single pointer doesn't zoom.
const spreadRatio = (before: readonly Point[], after: readonly Point[]): number => {
  const [from, to] = [spread(before), spread(after)];
  return from > 0 && to > 0 ? to / from : 1;
};

const spread = ([first, second]: readonly Point[]): number =>
  first === undefined || second === undefined ? 0 : Math.hypot(second.x - first.x, second.y - first.y);

// Between a tooltip and its anchor, and between a tooltip and the window's edge.
const tooltip = { gap: 6, margin: 8 } as const;

/** Where a tooltip's top left goes: centred above its anchor, below it when there is no room above, never past the window's sides or bottom. */
export const tooltipAt = (anchor: Box, size: Size, window: Size): Point => {
  const centred = anchor.x + anchor.width / 2 - size.width / 2;
  const above = anchor.y - tooltip.gap - size.height;
  const y = above < tooltip.margin ? anchor.y + anchor.height + tooltip.gap : above;
  return { x: within(centred, size.width, window.width), y: within(y, size.height, window.height) };
};

const within = (start: number, length: number, room: number): number =>
  Math.max(tooltip.margin, Math.min(start, room - length - tooltip.margin));
