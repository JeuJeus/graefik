// Pure: the /api/trace JSON, validated at the boundary, and how the Trace tab words it.
import { isBoolean, isString, listOf, optional, optionalStrings, shaped } from "../model/checks.ts";
import { entryPointTitle } from "../model/entrypoints.ts";
import type { Way } from "../exposure/exposure.ts";
import { entryPointGate, type Gate, middlewareGate, type Risk, riskOf } from "../model/gates.ts";
import type { GraphJSON, NodeJSON } from "../model/graph.ts";

/** JSON contract of GET /api/trace: one hop per entrypoint the request passes. */
export type TraceJSON = { readonly hops: readonly HopJSON[] };

export type HopJSON = {
  readonly entryPoint: string;
  readonly tls?: boolean;
  readonly outcome: string;
  // Routers tried before one of routers whose rules a URL can't decide.
  readonly candidates?: readonly string[];
  // Ambiguous: the matching routers Traefik tries in undefined order.
  readonly tied?: readonly string[];
  // Routers that may match too, ordered after routers only by the assumed providers.precedence.
  readonly precedenceOver?: readonly string[];
  readonly entryPointMiddlewares?: readonly string[];
  // Outermost parent first.
  readonly routers?: readonly RouterStepJSON[];
  readonly redirectedBy?: string;
  readonly rejectedBy?: string;
  readonly deniedEncodedCharacter?: string;
  readonly service?: string;
  readonly servers?: readonly string[];
};

export type RouterStepJSON = { readonly name: string; readonly middlewares?: readonly string[] };

const isRouterStepJSON = shaped({ name: isString, middlewares: optionalStrings });

const isHopJSON = shaped({
  entryPoint: isString,
  tls: optional(isBoolean),
  outcome: isString,
  candidates: optionalStrings,
  tied: optionalStrings,
  precedenceOver: optionalStrings,
  entryPointMiddlewares: optionalStrings,
  routers: optional(listOf(isRouterStepJSON)),
  redirectedBy: optional(isString),
  rejectedBy: optional(isString),
  deniedEncodedCharacter: optional(isString),
  service: optional(isString),
  servers: optionalStrings,
});

const isTraceJSON = (value: unknown): value is TraceJSON => shaped({ hops: listOf(isHopJSON) })(value);

/** Validates untrusted JSON as the /api/trace shape; undefined if it isn't. */
export const parseTraceJSON = (value: unknown): TraceJSON | undefined => (isTraceJSON(value) ? value : undefined);

// Each outcome Go reports, in words; Traefik's names only as text. Maps,
// so an outcome like "constructor" never reaches a built-in property.
const fixedVerdicts: ReadonlyMap<string, string> = new Map([
  ["not found", "No router matches: Traefik answers 404"],
  ["redirect loop", "Redirect loop: the entrypoint redirect leads back to an entrypoint already passed"],
]);

const rejection = (hop: HopJSON): string =>
  hop.deniedEncodedCharacter === undefined
    ? `Rejected by ${hop.rejectedBy ?? "a middleware"}`
    : `Rejected by the entrypoint: it denies ${hop.deniedEncodedCharacter} in the path`;

const verdicts: ReadonlyMap<string, (hop: HopJSON) => string> = new Map([
  ["routed", (hop: HopJSON) => `Reaches ${hop.service ?? "no service"}`],
  ["redirected", (hop: HopJSON) => `Redirected by ${hop.redirectedBy ?? "a redirect"}`],
  ["ambiguous", (hop: HopJSON) => `Ambiguous: ${(hop.tied ?? []).join(", ")} match in undefined order (same priority)`],
  ["rejected", rejection],
]);


/** What happens to the request on this hop, in words. */
export const verdictOf = (hop: HopJSON): string =>
  verdicts.get(hop.outcome)?.(hop) ?? fixedVerdicts.get(hop.outcome) ?? `Outcome: ${hop.outcome}`;

/** The routers that may take the request instead of the one the trace follows. */
export const hopNotes = (hop: HopJSON): readonly string[] => [
  ...(hop.candidates ?? []).map((name) => `${name} is tried first and may take the request: its rule depends on more than the URL`),
  ...(hop.precedenceOver ?? []).map(
    (name) => `${name} may match too: it comes after only by the assumed providers.precedence`,
  ),
];

/** A box on the path a request takes: its name, the middlewares it runs, and more about it. */
export type Step = { readonly label: string; readonly gates: readonly Gate[]; readonly details: readonly string[] };

/** The path the request takes on this hop: entrypoint, routers outermost first, then the service. */
export const pathOf = (graph: GraphJSON, hop: HopJSON): readonly Step[] => [
  entryPointStep(graph, hop),
  ...(hop.routers ?? []).map((router) => routerStep(graph, router)),
  ...(hop.service === undefined ? [] : [{ label: hop.service, gates: [], details: hop.servers ?? [] }]),
];

const entryPointStep = (graph: GraphJSON, hop: HopJSON): Step => {
  const node = graph.nodes.find((each) => each.kind === "entrypoint" && each.name === hop.entryPoint);
  const title = node === undefined ? hop.entryPoint : entryPointTitle(node);
  return {
    label: hop.tls === true ? `${title} (TLS)` : title,
    gates: (hop.entryPointMiddlewares ?? []).map((name) => entryPointGate(graph, name)),
    details: [],
  };
};

const routerStep = (graph: GraphJSON, router: RouterStepJSON): Step => ({
  label: router.name,
  gates: (router.middlewares ?? []).map((name) => middlewareGate(graph, name)),
  details: [],
});

/**
 * The risk of a routed hop, as the graph draws the row of its last router on
 * the hop's entrypoint, so the Trace tab agrees with the graph; none when the
 * request reaches no service.
 */
export const hopRisk = (graph: GraphJSON, hop: HopJSON): Risk | undefined => {
  const last = (hop.routers ?? []).at(-1);
  if (hop.outcome !== "routed" || last === undefined) return undefined;
  const depth = (hop.routers ?? []).length - 1;
  return riskOf(graph, { router: `router:${last.name}`, entryPoint: `entrypoint:${hop.entryPoint}`, depth });
};

// Go answers 400 for an unknown entrypoint or an invalid URL, 502 when
// Traefik's routing can't be fetched.
const failures: ReadonlyMap<number, string> = new Map([
  [400, "the URL or the entrypoint is not valid"],
  [502, "routing data unavailable"],
]);

/** Why a trace failed, by the HTTP status of the answer (none if there was none). */
export const traceFailureText = (status: number | undefined): string =>
  `Not traced: ${failures.get(status ?? 0) ?? "the trace failed"}`;

/** What the trace form is filled with; incomplete when the user has to fill in a host or path. */
export type TraceRequest = { readonly entryPoint: string; readonly url: string; readonly complete: boolean };

/**
 * The request a host card's way in traces: its entrypoint, and the URL of the
 * host and its first path, over https for a TLS router. A host or path the
 * rule matches only by pattern stays empty for the user to fill in.
 */
export const traceRequestOf = (graph: GraphJSON, host: string, way: Way): TraceRequest | undefined => {
  const router = graph.nodes.find((node) => node.id === way.row.router);
  if (way.entryPoint === undefined || router === undefined) return undefined;
  const [exactHost, exactPath] = [exactHostOf(router, host), exactPathOf(router, way.paths)];
  return {
    entryPoint: way.entryPoint.name,
    url: `${schemeOf(router)}://${exactHost ?? ""}${exactPath ?? "/"}`,
    complete: exactHost !== undefined && exactPath !== undefined,
  };
};

const schemeOf = (router: NodeJSON): string => (router.tls === true ? "https" : "http");

const exactHostOf = (router: NodeJSON, host: string): string | undefined =>
  exactHostsOf(router).includes(host) ? host : undefined;

// The way's first path if the rule names it as it is; the root if it names none.
const exactPathOf = (router: NodeJSON, paths: readonly string[]): string | undefined => {
  const [path] = paths;
  if (path === undefined) return "/";
  return (router.paths ?? []).includes(path) ? path : undefined;
};

// The host names a request reaching the router can have, wildcards left out.
const exactHostsOf = (router: NodeJSON): readonly string[] =>
  ((router.effectiveHosts ?? router).hosts ?? []).filter((name) => !name.startsWith("*"));
