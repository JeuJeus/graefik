// Pure: what the detail panel shows for a selected node.
import type { GraphJSON, NodeJSON } from "./graph.ts";

/** A titled list of terms, each with one or more values, rendered as text. */
export type NodeDetails = {
  readonly title: string;
  readonly rows: readonly DetailRow[];
};

export type DetailRow = {
  readonly term: string;
  readonly values: readonly string[];
};

/** The details of the node with this id; undefined if the graph has none. */
export const nodeDetails = (graph: GraphJSON, id: string): NodeDetails | undefined => {
  const node = graph.nodes.find((candidate) => candidate.id === id);
  return node === undefined ? undefined : toDetails(node);
};

const toDetails = (node: NodeJSON): NodeDetails => ({
  title: node.name,
  rows: [
    { term: "Kind", values: [node.kind] },
    { term: "Status", values: node.status === undefined ? [] : [node.status] },
    { term: "Middlewares", values: node.middlewares ?? [] },
    { term: "Errors", values: node.errors ?? [] },
  ].filter(hasValues),
});

const hasValues = (row: DetailRow): boolean => row.values.length > 0;
