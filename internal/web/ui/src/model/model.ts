// Pure: the lookups and the host cards, worked out once per graph shown.
import { exposure, type HostCard } from "./exposure.ts";
import type { GraphJSON } from "./graph.ts";
import { type Lookups, lookupsOf } from "./lookups.ts";

/** The lookups and the host cards, worst first. */
export type Model = Lookups & { readonly cards: readonly HostCard[] };

export const modelOf = (graph: GraphJSON): Model => {
  const lookups = lookupsOf(graph);
  return { ...lookups, cards: exposure(lookups) };
};
