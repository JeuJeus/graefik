// Pure: the router rows of the graph, entrypoint by entrypoint (by zone,
// then name; the graph may reorder the entrypoints): each
// entrypoint's routers in the order Traefik tries them, children right
// below their parent.
import type { GraphJSON, NodeJSON, ZoneJSON } from "./graph.ts";

/** One router on one entrypoint; children sit depth levels below their root. */
export type Row = { readonly router: string; readonly entryPoint: string | undefined; readonly depth: number };

/** A row's key, unique among the rows: a router once per entrypoint. */
export const rowKey = (row: Pick<Row, "router" | "entryPoint">): string => JSON.stringify([row.entryPoint, row.router]);

type RowView = {
  readonly routers: ReadonlyMap<string, NodeJSON>;
  readonly children: ReadonlyMap<string, readonly string[]>;
  readonly onEntryPoint: ReadonlyMap<string, readonly string[]>;
  // Parent → its children in the order it tries them (router ids).
  readonly tried: ReadonlyMap<string, readonly string[]>;
  readonly graph: GraphJSON;
};

// The routers already placed.
type Placed = { readonly rows: readonly Row[]; readonly seen: ReadonlySet<string> };

const nothingPlaced: Placed = { rows: [], seen: new Set() };

// Untrusted data: a chain of parents deeper than this goes on as rows of its own.
const maxDepth = 32;

export const rows = (graph: GraphJSON): readonly Row[] => allRows(rowBlocks(graph));

/** As the graph draws them, given the rows' depths in drawing order: a row's parent is the nearest row above it one level up; a root has none. */
export const parentIndex = (depths: readonly number[], index: number): number | undefined => {
  const depth = depths[index] ?? 0;
  const at = depth === 0 ? -1 : depths.slice(0, index).findLastIndex((above) => above === depth - 1);
  return at < 0 ? undefined : at;
};

/** Every row: the entrypoints' in their order, then the unreached. */
export const allRows = ({ blocks, unreached }: RowBlocks): readonly Row[] => [...blocks.flatMap((block) => block.rows), ...unreached];

/** One entrypoint's rows, in the order Traefik tries them. */
export type Block = { readonly entryPoint: NodeJSON; readonly rows: readonly Row[] };

/** The rows by entrypoint, by zone, then name, and the rows no entrypoint reaches. */
export type RowBlocks = { readonly blocks: readonly Block[]; readonly unreached: readonly Row[] };

export const rowBlocks = (graph: GraphJSON): RowBlocks => {
  const view = rowView(graph);
  const blocks = entryPointsByZone(graph).map((entryPoint) => ({ entryPoint, rows: columnRows(view, entryPoint).rows }));
  return { blocks, unreached: unreachedRows(view, blocks.flatMap((block) => block.rows)) };
};

const rowView = (graph: GraphJSON): RowView => {
  const routerNodes = graph.nodes.filter((node) => node.kind === "router");
  return {
    routers: new Map(routerNodes.map((node) => [node.id, node])),
    children: targetsBy(graph, (from, to) => from.startsWith("router:") && to.startsWith("router:")),
    onEntryPoint: targetsBy(graph, (from, to) => from.startsWith("entrypoint:") && to.startsWith("router:")),
    tried: new Map(
      (graph.childOrders ?? []).map((order) => [order.parent, order.routers]),
    ),
    graph,
  };
};

const targetsBy = (
  graph: GraphJSON,
  isWanted: (from: string, to: string) => boolean,
): ReadonlyMap<string, readonly string[]> => {
  const wanted = graph.edges.filter((edge) => isWanted(edge.from, edge.to));
  const grouped = Map.groupBy(wanted, (edge) => edge.from);
  return new Map([...grouped].map(([from, edges]) => [from, edges.map((edge) => edge.to)]));
};

// Every zone, most exposed first.
const zoneRanks: ReadonlyMap<string, number> = new Map(Object.entries({ public: 0, lan: 1, unknown: 2 } satisfies Record<ZoneJSON, number>));

const rankOf = (node: NodeJSON): number => zoneRanks.get(node.zone ?? "unknown") ?? zoneRanks.size;

// The entrypoints by zone: public, LAN, unknown, each by name.
const entryPointsByZone = (graph: GraphJSON): readonly NodeJSON[] =>
  graph.nodes
    .filter((node) => node.kind === "entrypoint")
    .toSorted((a, b) => rankOf(a) - rankOf(b) || a.name.localeCompare(b.name));

const columnRows = (view: RowView, entryPoint: NodeJSON): Placed =>
  rootsOf(view, entryPoint).reduce<Placed>(
    (placed, root) => withRows(placed, descend(view, { id: root, entryPoint: entryPoint.id, depth: 0 }, placed.seen)),
    nothingPlaced,
  );

// The entrypoint's routers in its plain, then its TLS order; those the orders
// leave out (disabled ones) after them. Not the entrypoint's own redirect.
const rootsOf = (view: RowView, entryPoint: NodeJSON): readonly string[] => {
  const ordered = [false, true].flatMap((tls) => orderedRouters(view, entryPoint.id, tls));
  const all = [...ordered, ...(view.onEntryPoint.get(entryPoint.id) ?? [])];
  return [...new Set(all)].filter((id) => isRowRouter(view, id));
};

const orderedRouters = (view: RowView, entryPointId: string, tls: boolean): readonly string[] =>
  (view.graph.routerOrders ?? [])
    .filter((order) => order.entryPoint === entryPointId && (order.tls ?? false) === tls)
    .flatMap((order) => order.routers);

const isRowRouter = (view: RowView, id: string): boolean => {
  const node = view.routers.get(id);
  return node !== undefined && node.entryPointRedirect !== true;
};

type Step = { readonly id: string; readonly entryPoint: string | undefined; readonly depth: number };

// A router's row and, below it, its children's: each router once per column,
// which also ends a loop of parents.
const descend = (view: RowView, step: Step, seen: ReadonlySet<string>): Placed => {
  if (seen.has(step.id) || step.depth > maxDepth) return { rows: [], seen };
  const own: Placed = { rows: [{ router: step.id, entryPoint: step.entryPoint, depth: step.depth }], seen: new Set([...seen, step.id]) };
  return childrenInOrder(view, step.id).reduce<Placed>(
    (placed, child) => withRows(placed, descend(view, { ...step, id: child, depth: step.depth + 1 }, placed.seen)),
    own,
  );
};

// The children in the order their parent tries them; those it leaves out
// (children with errors) after them.
const childrenInOrder = (view: RowView, parent: string): readonly string[] => [
  ...new Set([...(view.tried.get(parent) ?? []), ...(view.children.get(parent) ?? [])]),
];

const withRows = (placed: Placed, more: Placed): Placed => ({ rows: [...placed.rows, ...more.rows], seen: more.seen });

// Routers no entrypoint reaches (a loop of parents, a missing parent): rows
// of their own at the end, so nothing Traefik lists goes unseen.
const unreachedRows = (view: RowView, placedRows: readonly Row[]): readonly Row[] => {
  const placed = new Set(placedRows.map((placedRow) => placedRow.router));
  const unreached = [...view.routers.keys()].filter((id) => !placed.has(id) && isRowRouter(view, id));
  return unreached.reduce<Placed>(
    (soFar, id) => withRows(soFar, descend(view, { id, entryPoint: undefined, depth: 0 }, soFar.seen)),
    { rows: [], seen: placed },
  ).rows;
};
