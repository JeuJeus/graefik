// Pure: what a selection lights in the graph (drawn boxes by key) and which
// host cards it marks, so the graph and the panel show the same thing.
import { anyHost } from "./matches.ts";
import type { Model } from "./model.ts";
import { type Row, rowKey } from "./rows.ts";
import type { HopJSON, TraceJSON } from "./trace.ts";

/** The keys of the boxes lit; an edge is lit when both its ends are. The host cards marked. */
export type Selection = { readonly lit: ReadonlySet<string>; readonly hosts: readonly string[] };

/** Nothing lit, no host card marked. */
export const noSelection: Selection = { lit: new Set(), hosts: [] };

/** Every way into the hosts, as their host cards list them. */
export const selectHosts = (model: Model, hosts: readonly string[]): Selection => {
  const cards = model.cards.filter((card) => hosts.includes(card.host));
  return { lit: litPaths(model, cards.flatMap((card) => card.ways.map((way) => way.row))), hosts: cards.map((card) => card.host) };
};

/** What clicking a drawn box selects: a router row its hosts (else itself), any other box its node. */
export const selectDrawn = (model: Model, key: string): Selection => {
  const row = model.rows.find((candidate) => rowKey(candidate) === key);
  return row === undefined ? selectNode(model, key) : hostsOr(model, row.router, [row]);
};

/** A router its hosts (else all its rows); an entrypoint or service itself and the rows it serves or is used by. */
export const selectNode = (model: Model, id: string): Selection => {
  if (!model.graph.nodes.some((node) => node.id === id)) return noSelection;
  if (id.startsWith("router:")) return hostsOr(model, id, model.rows.filter((row) => row.router === id));
  const users = model.rows.filter((row) => row.entryPoint === id || leadsTo(model, row.router, id));
  return { lit: new Set([id, ...litPaths(model, users)]), hosts: [] };
};

/** The row's own path. */
export const selectRow = (model: Model, row: Row): Selection => ({ lit: litPaths(model, [row]), hosts: [] });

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
const hostsOr = (model: Model, router: string, fallback: readonly Row[]): Selection => {
  const hosts = namedHostsOf(model, router);
  return hosts.length > 0 ? selectHosts(model, hosts) : { lit: litPaths(model, fallback), hosts: [] };
};

const namedHostsOf = (model: Model, router: string): readonly string[] =>
  model.cards
    .filter((card) => card.host !== anyHost && card.ways.some((way) => way.row.router === router))
    .map((card) => card.host);

const leadsTo = (model: Model, from: string, to: string): boolean =>
  model.graph.edges.some((edge) => edge.from === from && edge.to === to);

const litPaths = (model: Model, wanted: readonly Row[]): ReadonlySet<string> =>
  new Set(wanted.flatMap((row) => pathKeys(model, row)));

// Entrypoint, parents outermost first, the row, then the services it sends to.
const pathKeys = ({ graph, rows }: Model, row: Row): readonly string[] => [
  ...(row.entryPoint === undefined ? [] : [row.entryPoint]),
  ...parentsOf(rows, rows.findIndex((candidate) => rowKey(candidate) === rowKey(row))).map(rowKey),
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
