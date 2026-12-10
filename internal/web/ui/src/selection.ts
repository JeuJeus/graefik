// Pure: what a selection lights in the graph (drawn boxes by key) and which
// host cards it marks, so the graph and the panel show the same thing.
import { exposure } from "./exposure.ts";
import type { GraphJSON } from "./graph.ts";
import { anyHost } from "./matches.ts";
import { type Row, rowKey, rows } from "./rows.ts";
import type { HopJSON, TraceJSON } from "./trace.ts";

/** The keys of the boxes lit; an edge is lit when both its ends are. The host cards marked. */
export type Selection = { readonly lit: ReadonlySet<string>; readonly hosts: readonly string[] };

/** Nothing lit, no host card marked. */
export const noSelection: Selection = { lit: new Set(), hosts: [] };

/** Every way into the hosts, as their host cards list them. */
export const selectHosts = (graph: GraphJSON, hosts: readonly string[]): Selection => {
  const cards = exposure(graph).filter((card) => hosts.includes(card.host));
  return { lit: litPaths(graph, cards.flatMap((card) => card.ways.map((way) => way.row))), hosts: cards.map((card) => card.host) };
};

/** What clicking a drawn box selects: a router row its hosts (else itself), any other box its node. */
export const selectDrawn = (graph: GraphJSON, key: string): Selection => {
  const row = rows(graph).find((candidate) => rowKey(candidate) === key);
  return row === undefined ? selectNode(graph, key) : hostsOr(graph, row.router, [row]);
};

/** A router its hosts (else all its rows); an entrypoint or service itself and the rows it serves or is used by. */
export const selectNode = (graph: GraphJSON, id: string): Selection => {
  if (!graph.nodes.some((node) => node.id === id)) return noSelection;
  const all = rows(graph);
  if (id.startsWith("router:")) return hostsOr(graph, id, all.filter((row) => row.router === id));
  const users = all.filter((row) => row.entryPoint === id || leadsTo(graph, row.router, id));
  return { lit: new Set([id, ...litPaths(graph, users)]), hosts: [] };
};

/** The row's own path. */
export const selectRow = (graph: GraphJSON, row: Row): Selection => ({ lit: litPaths(graph, [row]), hosts: [] });

/** Each hop's entrypoint, the routers it passes there, and its service. */
export const selectTrace = (traced: TraceJSON): Selection => ({ lit: new Set(traced.hops.flatMap(hopKeys)), hosts: [] });

const hopKeys = (hop: HopJSON): readonly string[] => {
  const entryPoint = `entrypoint:${hop.entryPoint}`;
  return [
    entryPoint,
    ...(hop.routers ?? []).map((router) => rowKey({ router: `router:${router.name}`, entryPoint })),
    ...(hop.service === undefined ? [] : [`service:${hop.service}`]),
  ];
};

// Any host is no host card worth marking: then only the rows themselves.
const hostsOr = (graph: GraphJSON, router: string, fallback: readonly Row[]): Selection => {
  const hosts = namedHostsOf(graph, router);
  return hosts.length > 0 ? selectHosts(graph, hosts) : { lit: litPaths(graph, fallback), hosts: [] };
};

const namedHostsOf = (graph: GraphJSON, router: string): readonly string[] =>
  exposure(graph)
    .filter((card) => card.host !== anyHost && card.ways.some((way) => way.row.router === router))
    .map((card) => card.host);

const leadsTo = (graph: GraphJSON, from: string, to: string): boolean =>
  graph.edges.some((edge) => edge.from === from && edge.to === to);

const litPaths = (graph: GraphJSON, wanted: readonly Row[]): ReadonlySet<string> => {
  const all = rows(graph);
  return new Set(wanted.flatMap((row) => pathKeys(graph, all, row)));
};

// Entrypoint, parents outermost first, the row, then the services it sends to.
const pathKeys = (graph: GraphJSON, all: readonly Row[], row: Row): readonly string[] => [
  ...(row.entryPoint === undefined ? [] : [row.entryPoint]),
  ...parentsOf(all, all.findIndex((candidate) => rowKey(candidate) === rowKey(row))).map(rowKey),
  rowKey(row),
  ...graph.edges.filter((edge) => edge.from === row.router && edge.to.startsWith("service:")).map((edge) => edge.to),
];

// As the graph draws them: a row's parent is the nearest row above it one level up.
const parentsOf = (all: readonly Row[], index: number): readonly Row[] => {
  const depth = all[index]?.depth ?? 0;
  const levels = Array.from({ length: depth }, (_, i) => depth - 1 - i);
  return levels.reduce<{ readonly above: number; readonly parents: readonly Row[] }>(
    (soFar, level) => {
      const at = all.slice(0, soFar.above).findLastIndex((candidate) => candidate.depth === level);
      const parent = all[at];
      return parent === undefined ? soFar : { above: at, parents: [parent, ...soFar.parents] };
    },
    { above: index, parents: [] },
  ).parents;
};

/** For j and k: the host shown a step from the first selected one, stopping at the ends; the first shown when none is. */
export const hostAfter = (shown: readonly string[], selected: readonly string[], step: number): string | undefined => {
  const at = shown.findIndex((host) => selected.includes(host));
  return at < 0 ? shown[0] : shown[Math.min(shown.length - 1, Math.max(0, at + step))];
};
