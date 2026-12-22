// Pure: what the views look up in a graph, worked out once per graph shown,
// so a keystroke or a click doesn't walk the routers again.
import type { GraphJSON, NodeJSON } from "./graph.ts";
import { allRows, type Row, rowBlocks, type RowBlocks, targetsBy } from "./rows.ts";

/** The graph with its rows as drawn, by entrypoint and all together, its nodes by id and each router's services. */
export type Lookups = {
  readonly graph: GraphJSON;
  readonly blocks: RowBlocks;
  readonly rows: readonly Row[];
  readonly nodes: ReadonlyMap<string, NodeJSON>;
  readonly servicesOf: ReadonlyMap<string, readonly string[]>;
};

export const lookupsOf = (graph: GraphJSON): Lookups => {
  const blocks = rowBlocks(graph);
  return {
    graph,
    blocks,
    rows: allRows(blocks),
    nodes: new Map(graph.nodes.map((node) => [node.id, node])),
    servicesOf: targetsBy(graph, (_, to) => to.startsWith("service:")),
  };
};
