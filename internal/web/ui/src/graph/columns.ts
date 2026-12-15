// Pure: the graph's three columns: entrypoints, router rows, services. Rows
// stack in the middle; entrypoints and services sit next to the rows they
// connect to, spread apart where they would overlap.
import type { GraphJSON, NodeJSON } from "../model/graph.ts";
import { type Row, rowKey, rows } from "../model/rows.ts";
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

export const columns = (graph: GraphJSON): Columns => {
  const placedRows = rows(graph).map(placeRow);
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

// Where an item would like to be (its top), before spreading apart.
type Wish = { readonly id: string; readonly y: number };

const entryPointBoxes = (graph: GraphJSON, placedRows: readonly PlacedRow[]): readonly Placed[] => {
  const entryPoints = graph.nodes.filter((node) => node.kind === "entrypoint");
  const own = new Map(entryPoints.map((node) => [node.id, ownWish(node, placedRows)] as const));
  const wishes = entryPoints.map((node) => ({ id: node.id, y: own.get(node.id) ?? redirectWish(node, own) ?? bottomOf(placedRows) }));
  return spreadOut(wishes, entryPointStack);
};

const ownWish = (node: NodeJSON, placedRows: readonly PlacedRow[]): number | undefined => {
  const centre = mean(placedRows.filter((placed) => placed.row.entryPoint === node.id).map((placed) => centreY(placed.box)));
  return centre === undefined ? undefined : centre - entryPointHeight / 2;
};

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
  const wishes = services.flatMap((id) => {
    const centre = mean((users.get(id) ?? []).flatMap((edge) => rowCentres.get(edge.from) ?? []).map((placed) => centreY(placed.box)));
    return centre === undefined ? [] : [{ id, y: centre - serviceHeight / 2 }];
  });
  const placed = settled(wishes, serviceStack);
  const unused = services.filter((id) => !users.has(id));
  return [...placed, ...linedUp(unused, serviceStack, restTop(placed, serviceStack, bottomOf(placedRows)))];
};

// Top to bottom by wish (ties by id, so the API's order doesn't matter), each
// as near its wish as its neighbours let it be.
const settled = (wishes: readonly Wish[], stack: Stack): readonly Placed[] => {
  const ordered = wishes.toSorted((a, b) => a.y - b.y || a.id.localeCompare(b.id));
  const tops = stacked(ordered.map((wish) => wish.y), stack.height + stack.gap);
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

// Top to bottom by wish (ties by id, so the API's order doesn't matter);
// each item where it wishes, or just below the one above.
const spreadOut = (wishes: readonly Wish[], stack: Stack): readonly Placed[] =>
  wishes
    .toSorted((a, b) => a.y - b.y || a.id.localeCompare(b.id))
    .reduce<readonly Placed[]>((placed, wish) => {
      const above = placed.at(-1)?.box;
      const y = above === undefined ? wish.y : Math.max(wish.y, above.y + above.height + stack.gap);
      return [...placed, { id: wish.id, box: { x: stack.x, y, width: stack.width, height: stack.height } }];
    }, []);
