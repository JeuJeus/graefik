// Pure layered layout: traffic flows left to right in columns (entrypoints,
// routers by depth, services), each column ordered to reduce edge crossings.
import type { EdgeJSON, GraphJSON, NodeJSON } from "./graph.ts";

export type Position = { readonly x: number; readonly y: number };

const columnGap = 240;
const rowGap = 96;
const sweeps = 4;

type Columns = ReadonlyMap<string, number>;
type Stacks = readonly (readonly string[])[];
type Neighbours = ReadonlyMap<string, readonly string[]>;

export const layout = (graph: GraphJSON): ReadonlyMap<string, Position> => {
  const predecessors = neighbours(graph.edges, (e) => [e.to, e.from]);
  const successors = neighbours(graph.edges, (e) => [e.from, e.to]);
  const columns = servicesLast(graph, longestPathColumns(graph, predecessors));
  const ordered = withFewerCrossings(stacks(columns), predecessors, successors);
  return new Map(ordered.flatMap((stack, column) => stack.map(positioned(column, stack.length))));
};

const neighbours = (edges: readonly EdgeJSON[], ends: (e: EdgeJSON) => readonly [string, string]): Neighbours =>
  new Map([...Map.groupBy(edges.map(ends), ([id]) => id)].map(([id, pairs]) => [id, pairs.map(([, other]) => other)]));

// A node's column is one past its furthest predecessor. Relaxing stops once a
// pass changes nothing, after a few passes for Traefik's shallow graphs; once
// per node is enough for any acyclic graph and bounds the work if the data has a cycle.
const longestPathColumns = (graph: GraphJSON, predecessors: Neighbours): Columns =>
  graph.nodes.reduce<Relaxation>(
    (relaxation) => (relaxation.settled ? relaxation : relaxOnce(relaxation.columns, predecessors)),
    { columns: new Map(graph.nodes.map((node) => [node.id, 0])), settled: false },
  ).columns;

type Relaxation = { readonly columns: Columns; readonly settled: boolean };

const relaxOnce = (columns: Columns, predecessors: Neighbours): Relaxation => {
  const relaxed = relax(columns, predecessors);
  return { columns: relaxed, settled: isSameColumns(relaxed, columns) };
};

const isSameColumns = (first: Columns, second: Columns): boolean =>
  [...first].every(([id, column]) => second.get(id) === column);

const relax = (columns: Columns, predecessors: Neighbours): Columns =>
  new Map(
    [...columns].map(([id, column]) => [
      id,
      Math.max(column, ...(predecessors.get(id) ?? []).map((from) => (columns.get(from) ?? -1) + 1)),
    ]),
  );

// Every request path ends in the same column, however many routers it passes.
const servicesLast = (graph: GraphJSON, columns: Columns): Columns => {
  const columnOf = (node: NodeJSON): number => columns.get(node.id) ?? 0;
  const lastColumn = Math.max(0, ...graph.nodes.filter((node) => !isService(node)).map((node) => columnOf(node) + 1));
  return new Map(graph.nodes.map((node) => [node.id, isService(node) ? lastColumn : columnOf(node)]));
};

const isService = (node: NodeJSON): boolean => node.kind === "service";

// The ids in each occupied column, top to bottom; sorted by id as a
// deterministic start. A router cycle pushes its nodes many columns right:
// skipping the empty columns keeps the graph compact.
const stacks = (columns: Columns): Stacks => {
  const byColumn = Map.groupBy(columns.keys(), (id) => columns.get(id) ?? 0);
  return [...byColumn.keys()].toSorted((a, b) => a - b).map((column) => (byColumn.get(column) ?? []).toSorted());
};

// Barycenter heuristic: each node moves towards the average height of its
// neighbours, sweeping left to right, then right to left (on the reversed columns).
const withFewerCrossings = (initial: Stacks, predecessors: Neighbours, successors: Neighbours): Stacks =>
  Array.from({ length: sweeps }).reduce<Stacks>(
    (current) => sweep(sweep(current, predecessors).toReversed(), successors).toReversed(),
    initial,
  );

// Columns are reordered one after another, each against its already reordered predecessor.
const sweep = (initial: Stacks, towards: Neighbours): Stacks =>
  initial.reduce<Stacks>(
    (current, _, column) => (column === 0 ? current : current.with(column, byBarycenter(current, column, towards))),
    initial,
  );

// Heights are computed once per node, not per comparison. The sort is stable,
// so ties keep their order and the layout stays deterministic.
const byBarycenter = (stacks: Stacks, column: number, towards: Neighbours): readonly string[] => {
  const rows = centredRows(stacks);
  const heightOf = (id: string): number =>
    mean((towards.get(id) ?? []).flatMap((other) => rows.get(other) ?? [])) ?? rows.get(id) ?? 0;
  const stack = stacks[column] ?? [];
  const heights = new Map(stack.map((id) => [id, heightOf(id)]));
  return stack.toSorted((a, b) => (heights.get(a) ?? 0) - (heights.get(b) ?? 0));
};

const centredRows = (stacks: Stacks): ReadonlyMap<string, number> =>
  new Map(stacks.flatMap((stack) => stack.map((id, row) => [id, centred(row, stack.length)] as const)));

const mean = (values: readonly number[]): number | undefined =>
  values.length === 0 ? undefined : values.reduce((sum, value) => sum + value, 0) / values.length;

const positioned =
  (column: number, stackSize: number) =>
  (id: string, row: number): readonly [string, Position] => [
    id,
    { x: column * columnGap, y: centred(row, stackSize) * rowGap },
  ];

// Each column is centred on y = 0, so a lone node lines up with its neighbours.
const centred = (row: number, stackSize: number): number => row - (stackSize - 1) / 2;
