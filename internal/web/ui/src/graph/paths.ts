// Pure: the points and SVG path data the edges and redirect lines are drawn with.
import type { Box, Point } from "./viewport.ts";

export const rightMiddle = (box: Box): Point => ({ x: box.x + box.width, y: box.y + box.height / 2 });
export const leftMiddle = (box: Box): Point => ({ x: box.x, y: box.y + box.height / 2 });

// A curve leaving to the right and entering from the left.
export const curve = (from: Point, to: Point): string => {
  const middle = (from.x + to.x) / 2;
  return `M${xy(from)} C${xy({ x: middle, y: from.y })} ${xy({ x: middle, y: to.y })} ${xy(to)}`;
};

export const xy = (point: Point): string => `${String(point.x)},${String(point.y)}`;
