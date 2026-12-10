// Pure: the Exposure tab's host cards: each host a router serves, the ways
// in to it, worst first by the risk the graph shows on their rows.
import { entryPointTitle, zoneText } from "./entrypoints.ts";
import { type Risk, riskOf } from "./gates.ts";
import type { GraphJSON, NodeJSON } from "./graph.ts";
import { pathChoices, reachedHostChoices } from "./matches.ts";
import { type Row, rows } from "./rows.ts";

/** One way into a host: a router row, its entrypoint and the paths it matches. */
export type Way = { readonly row: Row; readonly entryPoint: NodeJSON | undefined; readonly paths: readonly string[] };

export type HostCard = { readonly host: string; readonly risk: Risk | undefined; readonly ways: readonly Way[] };

type Listing = { readonly host: string; readonly way: Way };

export const exposure = (graph: GraphJSON): readonly HostCard[] => {
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  const listings = rows(graph).flatMap((row) => listingsOf(byId, row));
  return [...Map.groupBy(listings, (listing) => listing.host)]
    .map(([host, listed]) => hostCard(graph, host, listed.map((listing) => listing.way)))
    .toSorted((a, b) => rankOf(a.risk) - rankOf(b.risk) || a.host.localeCompare(b.host));
};

const listingsOf = (byId: ReadonlyMap<string, NodeJSON>, row: Row): readonly Listing[] => {
  const router = byId.get(row.router);
  if (router === undefined || !servesFrom(router, row)) return [];
  const way: Way = { row, entryPoint: byId.get(row.entryPoint ?? ""), paths: pathChoices(router).filter(isNamed) };
  return reachedHostChoices(router).map((host) => ({ host, way }));
};

// Go decides the ways in (any guard: a redirect is a way in too); a disabled
// router serves nothing, whatever ways its edges give it.
const servesFrom = (router: NodeJSON, row: Row): boolean =>
  router.status !== "disabled" && (router.ways ?? []).some((way) => `entrypoint:${way.entryPoint}` === row.entryPoint);

const isNamed = (path: string): boolean => path !== "";

const hostCard = (graph: GraphJSON, host: string, ways: readonly Way[]): HostCard => {
  const risks = ways.map((way) => riskOf(graph, way.row));
  return { host, risk: worstFirst.find((risk) => risks.includes(risk)), ways };
};

const worstFirst: readonly Risk[] = ["danger", "warn"];

const rankOf = (risk: Risk | undefined): number => (risk === undefined ? worstFirst.length : worstFirst.indexOf(risk));

/** How the panel names a way in: "Internet, web :80 /api". */
export const wayText = (way: Way): string => {
  const entryPoint = way.entryPoint === undefined ? "unknown entrypoint" : `${zoneText(way.entryPoint)}, ${entryPointTitle(way.entryPoint)}`;
  return [entryPoint, ...way.paths].join(" ");
};
