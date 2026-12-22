// Pure: what the views derive from a graph, worked out once per graph shown,
// so a keystroke or a click doesn't walk the routers again.
import { exposure, type HostCard } from "./exposure.ts";
import type { GraphJSON, NodeJSON } from "./graph.ts";
import { allRows, type Row, rowBlocks, type RowBlocks } from "./rows.ts";

/** The graph with what the views look up in it: its rows as drawn, by entrypoint and all together, its nodes by id and each router's services. */
export type Lookups = {
  readonly graph: GraphJSON;
  readonly blocks: RowBlocks;
  readonly rows: readonly Row[];
  readonly nodes: ReadonlyMap<string, NodeJSON>;
  readonly servicesOf: ReadonlyMap<string, readonly string[]>;
};

/** The lookups and the host cards, worst first. */
export type Model = Lookups & { readonly cards: readonly HostCard[] };

export const modelOf = (graph: GraphJSON): Model => {
  const lookups = lookupsOf(graph);
  return { ...lookups, cards: exposure(lookups) };
};

const lookupsOf = (graph: GraphJSON): Lookups => {
  const blocks = rowBlocks(graph);
  return {
    graph,
    blocks,
    rows: allRows(blocks),
    nodes: new Map(graph.nodes.map((node) => [node.id, node])),
    servicesOf: servicesByRouter(graph),
  };
};

const servicesByRouter = (graph: GraphJSON): ReadonlyMap<string, readonly string[]> => {
  const toServices = graph.edges.filter((edge) => edge.to.startsWith("service:"));
  return new Map([...Map.groupBy(toServices, (edge) => edge.from)].map(([router, edges]) => [router, edges.map((edge) => edge.to)]));
};
