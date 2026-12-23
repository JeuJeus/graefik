// Pure: the lines from a redirecting entrypoint to the one it redirects to.
import type { GraphJSON } from "../model/graph.ts";
import { leftMiddle, xy } from "./paths.ts";
import type { Placed } from "./placed.ts";
import type { SceneEdge } from "./scene-types.ts";
import { baselineBelowMiddle } from "./shapes.ts";
import type { Box, Point } from "./viewport.ts";

export const redirectEdges = (graph: GraphJSON, placedEntryPoints: readonly Placed[]): readonly SceneEdge[] =>
  redirectsOf(graph, placedEntryPoints).map(redirectEdge);

/** Where the redirects routed round boxes run, for the bounds. */
export const redirectGutters = (graph: GraphJSON, placedEntryPoints: readonly Placed[]): readonly Box[] =>
  redirectsOf(graph, placedEntryPoints)
    .filter((redirect) => redirect.around)
    .map(gutterBox);

// A line where the redirecting entrypoint's box meets its target's, named;
// when other boxes lie between, round them in a gutter left of the column.
const redirectInset = 24;
const redirectLabelOffset: Point = { x: 8, y: baselineBelowMiddle };
// Distances left of the entrypoint column: the line, the middle of its
// upright label, and the gutter's whole width.
const gutter = { line: 12, label: 22, width: 30 } as const;

type Redirect = { readonly from: Box; readonly to: Box; readonly ends: SceneEdge["ends"]; readonly around: boolean };

const redirectsOf = (graph: GraphJSON, placedEntryPoints: readonly Placed[]): readonly Redirect[] => {
  const entryPoints = new Map(placedEntryPoints.map((item) => [item.id, item]));
  const boxes = placedEntryPoints.map((item) => item.box);
  return graph.nodes.flatMap((node) => {
    const [from, to] = [entryPoints.get(node.id), entryPoints.get(node.redirectTo ?? "")];
    return node.kind !== "entrypoint" || from === undefined || to === undefined
      ? []
      : [{ from: from.box, to: to.box, ends: [from.id, to.id], around: hasBoxBetween(from.box, to.box, boxes) }];
  });
};

const hasBoxBetween = (from: Box, to: Box, boxes: readonly Box[]): boolean => {
  const [top, bottom] = [Math.min(from.y, to.y), Math.max(from.y, to.y)];
  return boxes.some((box) => box.y > top && box.y < bottom);
};

const redirectEdge = (redirect: Redirect): SceneEdge => (redirect.around ? aroundEdge(redirect) : straightEdge(redirect));

const straightEdge = ({ from, to, ends }: Redirect): SceneEdge => {
  const x = from.x + redirectInset;
  const [start, end] = from.y < to.y ? [from.y + from.height, to.y] : [from.y, to.y + to.height];
  const position = { x: x + redirectLabelOffset.x, y: (start + end) / 2 + redirectLabelOffset.y };
  return { path: `M${xy({ x, y: start })} L${xy({ x, y: end })}`, ends, classes: ["redirect"], label: { position, text: "redirects", classes: [] } };
};

const aroundEdge = ({ from, to, ends }: Redirect): SceneEdge => {
  const [start, end] = [leftMiddle(from), leftMiddle(to)];
  const x = from.x - gutter.line;
  const position = { x: from.x - gutter.label, y: (start.y + end.y) / 2 };
  return {
    path: `M${xy(start)} L${xy({ x, y: start.y })} L${xy({ x, y: end.y })} L${xy(end)}`,
    ends,
    classes: ["redirect"],
    label: { position, text: "redirects", classes: ["upright"] },
  };
};

const gutterBox = ({ from, to }: Redirect): Box => {
  const [top, bottom] = [Math.min(from.y, to.y), Math.max(from.y + from.height, to.y + to.height)];
  return { x: from.x - gutter.width, y: top, width: gutter.width, height: bottom - top };
};
