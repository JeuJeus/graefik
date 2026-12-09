// Pure: where the drawing sits in the container. Screen = world × scale + (x, y).

export type Viewport = { readonly x: number; readonly y: number; readonly scale: number };
export type Box = { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
export type Point = { readonly x: number; readonly y: number };
export type Size = { readonly width: number; readonly height: number };

const padding = 40;
// Beyond this, nodes and labels would be blown up.
const maxScale = 1.5;
// Keeps the scale positive and finite, so the view can always be zoomed back.
const minScale = 0.01;

/** The view that shows the whole drawing (its bounds) centred in the container. */
export const fit = (bounds: Box, container: Size): Viewport => {
  const scale = clampScale(Math.min(fitting(container.width, bounds.width), fitting(container.height, bounds.height)));
  return {
    x: container.width / 2 - (bounds.x + bounds.width / 2) * scale,
    y: container.height / 2 - (bounds.y + bounds.height / 2) * scale,
    scale,
  };
};

// The scale at which an extent fills the room inside the padding; no extent fits at any scale.
const fitting = (room: number, extent: number): number => (extent > 0 ? (room - 2 * padding) / extent : maxScale);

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
