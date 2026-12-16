// Pure: what a selection lights in the graph (drawn boxes by key) and which
// host cards it marks, so the graph and the panel show the same thing.
import { anyHost } from "../model/matches.ts";
import type { Model } from "../model/model.ts";
import { type Row, rowKey } from "../model/rows.ts";
import type { HopJSON, TraceJSON } from "../model/trace-json.ts";

/** The keys of the boxes lit, the edges lit (by edgeKey) and the host cards marked. */
export type Selection = { readonly lit: ReadonlySet<string>; readonly edges: ReadonlySet<string>; readonly hosts: readonly string[] };

type Lit = Omit<Selection, "hosts">;

/** Nothing lit, no host card marked. */
export const noSelection: Selection = { lit: new Set(), edges: new Set(), hosts: [] };

/** An edge by its ends: only edges a request runs along light, so a redirect between two lit entrypoints stays dark. */
export const edgeKey = (from: string, to: string): string => `${from} → ${to}`;

/** Every way into the hosts, as their host cards list them. */
export const selectHosts = (model: Model, hosts: readonly string[]): Selection => {
  const cards = model.cards.filter((card) => hosts.includes(card.host));
  return { ...litPaths(model, cards.flatMap((card) => card.ways.map((way) => way.row))), hosts: cards.map((card) => card.host) };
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
  const users = litPaths(model, model.rows.filter((row) => row.entryPoint === id || leadsTo(model, row.router, id)));
  return { lit: new Set([id, ...users.lit]), edges: users.edges, hosts: [] };
};

/** The row's own path. */
export const selectRow = (model: Model, row: Row): Selection => ({ ...litPaths(model, [row]), hosts: [] });

/** Each hop's entrypoint, the routers it passes there, and its service; a redirect leads to the next hop. */
export const selectTrace = (traced: TraceJSON): Selection => {
  const paths = traced.hops.map(hopPath);
  return { ...litOf(paths), edges: new Set([...paths.flatMap(pathEdges), ...pairs(paths.map((path) => path.chain[0] ?? ""))]), hosts: [] };
};

const hopPath = (hop: HopJSON): Path => {
  const { entryPoint } = hop;
  return {
    chain: [entryPoint, ...(hop.routers ?? []).map(({ router }) => rowKey({ router, entryPoint }))],
    services: hop.service === undefined ? [] : [hop.service],
  };
};

// Any host is no host card worth marking: then only the rows themselves.
const hostsOr = (model: Model, router: string, fallback: readonly Row[]): Selection => {
  const hosts = namedHostsOf(model, router);
  return hosts.length > 0 ? selectHosts(model, hosts) : { ...litPaths(model, fallback), hosts: [] };
};

const namedHostsOf = (model: Model, router: string): readonly string[] =>
  model.cards
    .filter((card) => card.host !== anyHost && card.ways.some((way) => way.row.router === router))
    .map((card) => card.host);

const leadsTo = (model: Model, from: string, to: string): boolean =>
  model.graph.edges.some((edge) => edge.from === from && edge.to === to);

// A request's way in the graph: the boxes it passes in order, then the services the last one sends to.
type Path = { readonly chain: readonly string[]; readonly services: readonly string[] };

const litPaths = (model: Model, wanted: readonly Row[]): Lit => {
  const paths = wanted.map((row) => pathOf(model, row));
  return { ...litOf(paths), edges: new Set(paths.flatMap(pathEdges)) };
};

const litOf = (paths: readonly Path[]): Pick<Lit, "lit"> => ({ lit: new Set(paths.flatMap((path) => [...path.chain, ...path.services])) });

const pathEdges = ({ chain, services }: Path): readonly string[] => {
  const last = chain.at(-1);
  return [...pairs(chain), ...(last === undefined ? [] : services.map((service) => edgeKey(last, service)))];
};

// Each key with the one before it, as edges.
const pairs = (keys: readonly string[]): readonly string[] =>
  keys.flatMap((to, i) => {
    const from = keys[i - 1];
    return from === undefined ? [] : [edgeKey(from, to)];
  });

// Entrypoint, parents outermost first, the row; then the services it sends to.
const pathOf = ({ graph, rows }: Model, row: Row): Path => ({
  chain: [
    ...(row.entryPoint === undefined ? [] : [row.entryPoint]),
    ...parentsOf(rows, rows.findIndex((candidate) => rowKey(candidate) === rowKey(row))).map(rowKey),
    rowKey(row),
  ],
  services: graph.edges.filter((edge) => edge.from === row.router && edge.to.startsWith("service:")).map((edge) => edge.to),
});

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

/** Whether the selection lights a placeholder service, which then needs explaining. */
export const selectsPlaceholder = (model: Model, selection: Selection): boolean =>
  model.graph.nodes.some((node) => node.placeholder === true && selection.lit.has(node.id));
