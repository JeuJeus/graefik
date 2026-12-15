// Pure: the graph's three columns: entrypoints, router rows, services. Rows
// stack in the middle; entrypoints and services sit next to the rows they
// connect to, spread apart where they would overlap.
import type { GraphJSON, NodeJSON } from "../model/graph.ts";
import { type Row, rowKey, rows } from "../model/rows.ts";
import { untangled } from "./order.ts";
import { stacked } from "./stack.ts";
import type { Box } from "./viewport.ts";

// A row's id is its rowKey; an entrypoint's or service's, its node id.
export type Placed = { readonly id: string; readonly box: Box };
export type PlacedRow = Placed & { readonly row: Row };
export type Columns = {
  readonly entryPoints: readonly Placed[];
  readonly rows: readonly PlacedRow[];
  readonly services: readonly Placed[];
};

type Column = { readonly x: number; readonly width: number };

// A side column's boxes: all alike, kept a gap apart.
type Stack = Column & { readonly height: number; readonly gap: number };

const routerColumn: Column = { x: 217, width: 340 };

const rowPitch = 32;
const rowHeight = 26;
const childIndent = 16;
const entryPointHeight = 46;
const entryPointStack: Stack = { x: 0, width: 165, height: entryPointHeight, gap: 12 };
// Room for the "redirects" line between a redirecting entrypoint and its target.
const redirectGap = 24;
const serviceHeight = 24;
const serviceStack: Stack = { x: 607, width: 185, height: serviceHeight, gap: 6 };

export const columns = (graph: GraphJSON): Columns => laidOut(graph, rows(graph));

const laidOut = (graph: GraphJSON, inOrder: readonly Row[]): Columns => {
  const placedRows = inOrder.map(placeRow);
  return {
    entryPoints: entryPointBoxes(graph, placedRows),
    rows: placedRows,
    services: serviceBoxes(graph, placedRows),
  };
};

const placeRow = (row: Row, index: number): PlacedRow => {
  const indent = row.depth * childIndent;
  return {
    id: rowKey(row),
    row,
    box: { x: routerColumn.x + indent, y: index * rowPitch, width: routerColumn.width - indent, height: rowHeight },
  };
};

const centreY = (box: Box): number => box.y + box.height / 2;

const mean = (values: readonly number[]): number | undefined =>
  values.length === 0 ? undefined : values.reduce((sum, value) => sum + value, 0) / values.length;

// Where an item would like to be (its top), if anywhere in particular.
// A box may need more room below it than its column's gap.
// A service's links are where the rows that use it sit, to cross as few of them as it can.
type Wish = { readonly id: string; readonly y: number | undefined; readonly roomBelow?: number; readonly links?: readonly number[] };
type Place = Wish & { readonly y: number };

const entryPointBoxes = (graph: GraphJSON, placedRows: readonly PlacedRow[]): readonly Placed[] => {
  const entryPoints = graph.nodes.filter((node) => node.kind === "entrypoint");
  const own = new Map(entryPoints.map((node) => [node.id, ownWish(node, placedRows)] as const));
  const wishes = entryPoints.map((node) => ({
    id: node.id,
    y: own.get(node.id) ?? redirectWish(node, own),
    ...(isRedirecting(node) ? { roomBelow: redirectGap } : {}),
  }));
  return placedColumn(wishes, entryPointStack, bottomOf(placedRows));
};

const ownWish = (node: NodeJSON, placedRows: readonly PlacedRow[]): number | undefined => {
  const centre = mean(placedRows.filter((placed) => placed.row.entryPoint === node.id).map((placed) => centreY(placed.box)));
  return centre === undefined ? undefined : centre - entryPointHeight / 2;
};

// Redirects everything to another entrypoint, drawn as a line between them.
const isRedirecting = (node: NodeJSON): boolean => (node.redirectTo ?? "") !== "";

// An entrypoint without rows of its own redirects everything: above its target.
const redirectWish = (node: NodeJSON, own: ReadonlyMap<string, number | undefined>): number | undefined => {
  const target = node.redirectTo === undefined ? undefined : own.get(node.redirectTo);
  return target === undefined ? undefined : target - entryPointHeight - redirectGap;
};

const bottomOf = (placedRows: readonly PlacedRow[]): number => placedRows.length * rowPitch;

const serviceBoxes = (graph: GraphJSON, placedRows: readonly PlacedRow[]): readonly Placed[] => {
  const rowCentres = Map.groupBy(placedRows, (placed) => placed.row.router);
  const users = Map.groupBy(
    graph.edges.filter((edge) => edge.to.startsWith("service:")),
    (edge) => edge.to,
  );
  const services = graph.nodes.filter((node) => node.kind === "service").map((node) => node.id);
  const wishes = services.map((id) => {
    const links = (users.get(id) ?? []).flatMap((edge) => rowCentres.get(edge.from) ?? []).map((placed) => centreY(placed.box));
    const centre = mean(links);
    return { id, y: centre === undefined ? undefined : centre - serviceHeight / 2, links };
  });
  return placedColumn(wishes, serviceStack, bottomOf(placedRows));
};

// Boxes that want a place settle near it; the others line up below them and the rows.
const placedColumn = (wishes: readonly Wish[], stack: Stack, floor: number): readonly Placed[] => {
  const placed = settled(wishes.flatMap((wish) => (wish.y === undefined ? [] : [{ ...wish, y: wish.y }])), stack);
  const rest = wishes.filter((wish) => wish.y === undefined).map((wish) => wish.id);
  return [...placed, ...linedUp(rest, stack, restTop(placed, stack, floor))];
};

// Top to bottom by wish (ties by id, so the API's order doesn't matter) and
// crossing few links, each as near its wish as its neighbours let it be.
const settled = (wishes: readonly Place[], stack: Stack): readonly Placed[] => {
  const ordered = untangled(wishes.toSorted((a, b) => a.y - b.y || a.id.localeCompare(b.id)).map((wish) => ({ ...wish, links: wish.links ?? [] })));
  const tops = stacked(ordered.map((wish) => ({ top: wish.y, space: stack.height + (wish.roomBelow ?? stack.gap) })));
  return ordered.map((wish, i) => boxIn(stack, wish.id, tops[i] ?? wish.y));
};

// Below the boxes placed and the rows: for boxes that want no place in particular.
const restTop = (placed: readonly Placed[], stack: Stack, floor: number): number => {
  const last = placed.at(-1)?.box;
  return last === undefined ? floor : Math.max(floor, last.y + last.height + stack.gap);
};

// By id, so the API's order doesn't matter.
const linedUp = (ids: readonly string[], stack: Stack, top: number): readonly Placed[] =>
  ids.toSorted((a, b) => a.localeCompare(b)).map((id, i) => boxIn(stack, id, top + i * (stack.height + stack.gap)));

const boxIn = (stack: Stack, id: string, y: number): Placed => ({ id, box: { x: stack.x, y, width: stack.width, height: stack.height } });
