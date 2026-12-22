// Pure: the graph's three columns: entrypoints, router rows, services. Rows
// stack in the middle; entrypoints and services sit next to the rows they
// connect to, spread apart where they would overlap.
import { isRedirecting } from "../model/entrypoints.ts";
import type { GraphJSON, NodeJSON } from "../model/graph.ts";
import { type Block, type Row, rowBlocks, rowKey } from "../model/rows.ts";
import { type Cost, layoutCost } from "./cost.ts";
import { untangled } from "./order.ts";
import { stacked } from "./stack.ts";
import { type Box, centreY } from "./viewport.ts";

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

export const entryPointHeight = 46;
const entryPointStack: Stack = { x: 0, width: 165, height: entryPointHeight, gap: 12 };
// Room for the "redirects" line between a redirecting entrypoint and its target.
const redirectGap = 24;

// Room for a zone band's margin, so no entrypoint box lies on a band.
const entryPointsToRows = 76;
const routerColumn: Column = { x: entryPointStack.x + entryPointStack.width + entryPointsToRows, width: 340 };

export const rowHeight = 26;
const rowGap = 6;
const rowPitch = rowHeight + rowGap;
const childIndent = 16;

const rowsToServices = 50;
export const serviceHeight = 24;
const serviceStack: Stack = { x: routerColumn.x + routerColumn.width + rowsToServices, width: 185, height: serviceHeight, gap: 6 };

export const columns = (graph: GraphJSON): Columns => {
  const { blocks, unreached } = rowBlocks(graph);
  const withRows = blocks.filter((block) => block.rows.length > 0);
  const attempt = (inOrder: readonly Block[]): Trial => {
    const placed = laidOut(graph, [...inOrder.flatMap((block) => block.rows), ...unreached]);
    return { blocks: inOrder, placed, cost: layoutCost(graph, placed) };
  };
  const rowCount = unreached.length + withRows.flatMap((block) => block.rows).length;
  return swappedBlocks({ best: attempt(withRows), trialsLeft: Math.floor(rowsLaidOutAtMost / Math.max(1, rowCount)) }, attempt).placed;
};

// Each order tried lays all rows out again; this bounds the work however
// many entrypoints and rows the data has.
const rowsLaidOutAtMost = 50_000;

// An order of the entrypoints' rows, laid out, and what that costs.
type Trial = { readonly blocks: readonly Block[]; readonly placed: Columns; readonly cost: Cost };
type Search = { readonly best: Trial; readonly trialsLeft: number };
type Attempt = (inOrder: readonly Block[]) => Trial;

// Neighbouring entrypoints swap, rows and all, while that crosses fewer
// links, or as many but shorter ones, whatever their zones.
const swappedBlocks = (search: Search, attempt: Attempt): Trial => {
  const next = search.best.blocks.slice(1).reduce<Search>((soFar, _, i) => trySwap(soFar, i, attempt), search);
  return next.best === search.best || next.trialsLeft <= 0 ? next.best : swappedBlocks(next, attempt);
};

const trySwap = (search: Search, i: number, attempt: Attempt): Search => {
  const [upper, lower] = [search.best.blocks[i], search.best.blocks[i + 1]];
  if (search.trialsLeft <= 0 || upper === undefined || lower === undefined) return search;
  const candidate = attempt(search.best.blocks.with(i, lower).with(i + 1, upper));
  return { best: isCheaper(candidate.cost, search.best.cost) ? candidate : search.best, trialsLeft: search.trialsLeft - 1 };
};

const isCheaper = (a: Cost, b: Cost): boolean => a.crossings < b.crossings || (a.crossings === b.crossings && a.travel < b.travel);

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

const mean = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;

// Where a box would like to be: a top for each of its links, none if it
// wants no place in particular, and the room it needs below it. A
// service's links are where the rows that use it sit, ascending, to cross
// as few of them as it can; an entrypoint's rows lie next to each other and
// cross no other's, so it has none to untangle.
type Wish = { readonly id: string; readonly tops: readonly number[]; readonly gapBelow: number; readonly links: readonly number[] };

const entryPointBoxes = (graph: GraphJSON, placedRows: readonly PlacedRow[]): readonly Placed[] => {
  const entryPoints = graph.nodes.filter((node) => node.kind === "entrypoint");
  // An entrypoint draws its lines to its root rows only; children hang off their parents.
  const rowsOf = Map.groupBy(
    placedRows.filter((placed) => placed.row.depth === 0),
    (placed) => placed.row.entryPoint,
  );
  const own = new Map(entryPoints.map((node) => [node.id, (rowsOf.get(node.id) ?? []).map((placed) => centreY(placed.box) - entryPointHeight / 2)] as const));
  const wishes = entryPoints.map((node) => {
    const tops = own.get(node.id) ?? [];
    return { id: node.id, tops: tops.length > 0 ? tops : redirectTops(node, own), gapBelow: isRedirecting(node) ? redirectGap : entryPointStack.gap, links: [] };
  });
  return placedColumn(wishes, entryPointStack, bottomOf(placedRows));
};

// An entrypoint without rows of its own redirects everything: above its target.
const redirectTops = (node: NodeJSON, own: ReadonlyMap<string, readonly number[]>): readonly number[] => {
  const target = own.get(node.redirectTo ?? "") ?? [];
  return target.length === 0 ? [] : [mean(target) - entryPointHeight - redirectGap];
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
    const links = (users.get(id) ?? [])
      .flatMap((edge) => rowCentres.get(edge.from) ?? [])
      .map((placed) => centreY(placed.box))
      .toSorted((a, b) => a - b);
    return { id, tops: links.map((link) => link - serviceHeight / 2), gapBelow: serviceStack.gap, links };
  });
  return placedColumn(wishes, serviceStack, bottomOf(placedRows));
};

// Boxes that want a place settle near it; the others line up below them and the rows.
const placedColumn = (wishes: readonly Wish[], stack: Stack, floor: number): readonly Placed[] => {
  const placed = settled(wishes.filter((wish) => wish.tops.length > 0), stack);
  const rest = wishes.filter((wish) => wish.tops.length === 0).map((wish) => wish.id);
  return [...placed, ...linedUp(rest, stack, restTop(placed, stack, floor))];
};

// Top to bottom by the average of their wishes (ties by id, so the API's
// order doesn't matter) and crossing few links, each as near its wishes as
// its neighbours let it be.
const settled = (wishes: readonly Wish[], stack: Stack): readonly Placed[] => {
  const byAverage = wishes.toSorted((a, b) => mean(a.tops) - mean(b.tops) || a.id.localeCompare(b.id));
  const ordered = untangled(byAverage);
  const tops = stacked(ordered.map((wish) => ({ tops: wish.tops, space: stack.height + wish.gapBelow })));
  return ordered.map((wish, i) => boxIn(stack, wish.id, tops[i] ?? 0));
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
