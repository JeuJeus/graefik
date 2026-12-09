// Pure: what the SVG shows for a graph — plain descriptions the shell turns
// into elements. Traefik strings only ever become text or aria-label values.
import { type EdgeJSON, type GraphJSON, nodeClasses, type NodeJSON } from "./graph.ts";
import { layout } from "./layout.ts";
import type { Box, Point } from "./viewport.ts";

export type Scene = {
  readonly nodes: readonly SceneNode[];
  readonly edges: readonly SceneEdge[];
  readonly bounds: Box;
};

export type SceneNode = {
  readonly id: string;
  readonly name: string;
  readonly position: Point;
  readonly classes: readonly string[];
  readonly parts: readonly Part[];
};

/** An SVG path's data; the arrowhead is the path's end marker. */
export type SceneEdge = { readonly path: string };

/** An SVG element without children; the shell creates it with these attributes and text. */
export type Part = {
  readonly tag: "polygon" | "rect" | "circle" | "text";
  readonly attributes: Readonly<Record<string, string>>;
  readonly text?: string;
};

export const scene = (graph: GraphJSON): Scene => {
  const positions = layout(graph);
  const nodes = graph.nodes.map((node) => toSceneNode(node, positions.get(node.id) ?? origin));
  return {
    nodes,
    edges: graph.edges.flatMap((edge) => toSceneEdges(edge, positions)),
    bounds: boundsOf(nodes.map(extentOf)),
  };
};

const origin: Point = { x: 0, y: 0 };

const toSceneNode = (node: NodeJSON, position: Point): SceneNode => ({
  id: node.id,
  name: node.name,
  position,
  classes: nodeClasses(node),
  parts: [shapeOf(node.kind), labelOf(node.name)],
});

// Parts are centred on the node's position; shapes fit a box of nodeSize.
const nodeSize = 44;
const half = String(nodeSize / 2);
// Where the entrypoint tag's point begins, left of its tip.
const tagPointLength = 12;
const tagShoulder = String(nodeSize / 2 - tagPointLength);
const routerCornerRadius = "8";

const circle: Part = { tag: "circle", attributes: { r: half } };

const shapes: Readonly<Record<string, Part>> = {
  // A tag pointing the way traffic flows.
  entrypoint: { tag: "polygon", attributes: { points: `-${half},-${half} ${tagShoulder},-${half} ${half},0 ${tagShoulder},${half} -${half},${half}` } },
  router: { tag: "rect", attributes: { x: `-${half}`, y: `-${half}`, width: String(nodeSize), height: String(nodeSize), rx: routerCornerRadius } },
};

const shapeOf = (kind: string): Part => shapes[kind] ?? circle;

// Below the shape, the text's baseline one line further down; generous
// estimates of the text's size, which the pure core cannot measure.
const labelLineHeight = 18;
const labelDescent = 8;
const labelCharacterWidth = 8;
const labelBaseline = nodeSize / 2 + labelLineHeight;
const labelBottom = labelBaseline + labelDescent;

const labelOf = (name: string): Part => ({ tag: "text", attributes: { y: String(labelBaseline) }, text: name });

const toSceneEdges = (edge: EdgeJSON, positions: ReadonlyMap<string, Point>): readonly SceneEdge[] => {
  const [from, to] = [positions.get(edge.from), positions.get(edge.to)];
  return from === undefined || to === undefined ? [] : [{ path: curve(from, to) }];
};

// A curve leaving the source to the right and entering the target from the left.
const curve = (from: Point, to: Point): string => {
  const [start, end] = [from.x + nodeSize / 2, to.x - nodeSize / 2];
  const middle = (start + end) / 2;
  return `M${xy(start, from.y)} C${xy(middle, from.y)} ${xy(middle, to.y)} ${xy(end, to.y)}`;
};

const xy = (x: number, y: number): string => `${String(x)},${String(y)}`;

// What a node covers around its position: the shape, and the label below it.
const extentOf = (node: SceneNode): Box => {
  const halfWidth = Math.max(nodeSize / 2, (node.name.length * labelCharacterWidth) / 2);
  const top = node.position.y - nodeSize / 2;
  return { x: node.position.x - halfWidth, y: top, width: 2 * halfWidth, height: node.position.y + labelBottom - top };
};

const boundsOf = (extents: readonly Box[]): Box => {
  if (extents.length === 0) return { x: 0, y: 0, width: 0, height: 0 };
  const left = Math.min(...extents.map((extent) => extent.x));
  const top = Math.min(...extents.map((extent) => extent.y));
  const right = Math.max(...extents.map((extent) => extent.x + extent.width));
  const bottom = Math.max(...extents.map((extent) => extent.y + extent.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
};
