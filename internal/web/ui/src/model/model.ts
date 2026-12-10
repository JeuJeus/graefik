// Pure: what the views derive from a graph, worked out once per graph shown,
// so a keystroke or a click doesn't walk the routers again.
import { exposure, type HostCard } from "../exposure/exposure.ts";
import type { GraphJSON } from "./graph.ts";
import { type Row, rows } from "./rows.ts";

/** The graph with its rows as drawn and its host cards, worst first. */
export type Model = { readonly graph: GraphJSON; readonly rows: readonly Row[]; readonly cards: readonly HostCard[] };

export const modelOf = (graph: GraphJSON): Model => ({ graph, rows: rows(graph), cards: exposure(graph) });
