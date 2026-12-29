// Pure: how the Trace tab words a trace (the JSON contract is model/trace-json.ts).
import { entryPointTitle } from "../model/entrypoints.ts";
import type { Way } from "../model/exposure.ts";
import { entryPointGate, type Gate, middlewareGate, type Risk, riskOf } from "../model/gates.ts";
import { nameOfNode, type NodeJSON } from "../model/graph.ts";
import type { Lookups } from "../model/lookups.ts";
import type { Model } from "../model/model.ts";
import type { HopJSON, OutcomeJSON, RouterStepJSON } from "../model/trace-json.ts";

const rejection: Worded = (_, hop) =>
  hop.deniedEncodedCharacter === undefined
    ? `Rejected by ${hop.rejectedBy ?? "a middleware"}`
    : `Rejected by the entrypoint: it denies ${hop.deniedEncodedCharacter} in the path`;

type Worded = (lookups: Lookups, hop: HopJSON) => string;

// Each outcome Go reports, in words; Traefik's names only as text. Maps, so
// an outcome like "constructor" never reaches a built-in property.
const fixedTexts = {
  "not found": "No router matches: Traefik answers 404",
  "redirect loop": "Redirect loop: the entrypoint redirect leads back to an entrypoint already passed",
} satisfies Partial<Record<OutcomeJSON, string>>;

const fixedVerdicts: ReadonlyMap<string, string> = new Map(Object.entries(fixedTexts));

// Together with fixedTexts, every outcome: a new one fails the type check here.
const verdicts: ReadonlyMap<string, Worded> = new Map(
  Object.entries({
    routed: (lookups, hop) => `Reaches ${hop.service === undefined ? "no service" : nameOfNode(lookups.nodes, hop.service)}`,
    redirected: (_, hop) => `Redirected by ${hop.redirectedBy ?? "a redirect"}`,
    ambiguous: (lookups, hop) => `Ambiguous: ${namesOf(lookups, hop.tied)} match in undefined order (same priority)`,
    rejected: rejection,
  } satisfies Record<Exclude<OutcomeJSON, keyof typeof fixedTexts>, Worded>),
);

/** What happens to the request on this hop, in words. */
export const verdictOf = (lookups: Lookups, hop: HopJSON): string =>
  verdicts.get(hop.outcome)?.(lookups, hop) ?? fixedVerdicts.get(hop.outcome) ?? `Outcome: ${hop.outcome}`;

/** The hops' verdicts in one line: what the status announces when a trace has run. */
export const traceSummary = (lookups: Lookups, hops: readonly HopJSON[]): string => hops.map((hop) => `${verdictOf(lookups, hop)}.`).join(" ");

const namesOf = (lookups: Lookups, ids: readonly string[] | undefined): string => (ids ?? []).map((id) => nameOfNode(lookups.nodes, id)).join(", ");

/** The routers that may take the request instead of the one the trace follows. */
export const hopNotes = (lookups: Lookups, hop: HopJSON): readonly string[] => [
  ...(hop.candidates ?? []).map((id) => `${nameOfNode(lookups.nodes, id)} is tried first and may take the request: its rule depends on more than the URL`),
  ...(hop.precedenceOver ?? []).map(
    (id) => `${nameOfNode(lookups.nodes, id)} may match too: it comes after only by the assumed providers.precedence`,
  ),
];

/** A box on the path a request takes: its name, the middlewares it runs, and more about it. */
export type Step = { readonly label: string; readonly gates: readonly Gate[]; readonly details: readonly string[] };

/** The path the request takes on this hop: entrypoint, routers outermost first, then the service. */
export const pathOf = (lookups: Lookups, hop: HopJSON): readonly Step[] => [
  entryPointStep(lookups, hop),
  ...(hop.routers ?? []).map((router) => routerStep(lookups, router)),
  ...(hop.service === undefined ? [] : [{ label: nameOfNode(lookups.nodes, hop.service), gates: [], details: hop.servers ?? [] }]),
];

const entryPointStep = (lookups: Lookups, hop: HopJSON): Step => {
  const node = lookups.nodes.get(hop.entryPoint);
  const title = node === undefined ? hop.entryPoint : entryPointTitle(node);
  return {
    label: hop.tls === true ? `${title} (TLS)` : title,
    gates: (hop.entryPointMiddlewares ?? []).map((name) => entryPointGate(lookups.graph, name)),
    details: [],
  };
};

const routerStep = (lookups: Lookups, router: RouterStepJSON): Step => ({
  label: nameOfNode(lookups.nodes, router.router),
  gates: (router.middlewares ?? []).map((name) => middlewareGate(lookups.graph, name)),
  details: [],
});

/**
 * The risk of a routed hop, as the graph draws the row of its last router on
 * the hop's entrypoint, so the Trace tab agrees with the graph; none when the
 * request reaches no service.
 */
export const hopRisk = (lookups: Lookups, hop: HopJSON): Risk | undefined => {
  const last = (hop.routers ?? []).at(-1);
  if (hop.outcome !== "routed" || last === undefined) return undefined;
  const depth = (hop.routers ?? []).length - 1;
  return riskOf(lookups, { router: last.router, entryPoint: hop.entryPoint, depth });
};

/** How the Trace tab colours a hop: its risk when routed; otherwise a note for a request stopped on purpose and a warning for faulty routing. */
export const hopTone = (lookups: Lookups, hop: HopJSON): Risk | "note" | undefined =>
  hop.outcome === "routed" ? hopRisk(lookups, hop) : unroutedTones.get(hop.outcome);

const unroutedTones: ReadonlyMap<string, Risk | "note"> = new Map(
  Object.entries({
    rejected: "note",
    redirected: "note",
    "not found": "warn",
    ambiguous: "warn",
    "redirect loop": "warn",
  } satisfies Record<Exclude<OutcomeJSON, "routed">, Risk | "note">),
);

// Go answers 400 for an unknown entrypoint or an invalid URL, 502 when
// Traefik's routing can't be fetched.
const badRequest = 400; // RFC 9110, section 15.5.1
const badGateway = 502; // RFC 9110, section 15.6.3
const failures: ReadonlyMap<number, string> = new Map([
  [badRequest, "the URL or the entrypoint is not valid"],
  [badGateway, "routing data unavailable"],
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
export const traceRequestOf = (lookups: Lookups, host: string, way: Way): TraceRequest | undefined => {
  const router = lookups.nodes.get(way.row.router);
  if (way.entryPoint === undefined || router === undefined) return undefined;
  const [exactHost, exactPath] = [exactHostOf(router, host), exactPathOf(router, way.paths)];
  return {
    entryPoint: way.entryPoint.name,
    url: urlOf(router, exactHost ?? "", exactPath ?? "/"),
    complete: exactHost !== undefined && exactPath !== undefined,
  };
};

// Over https for a TLS router.
const urlOf = (router: NodeJSON, host: string, path: string): string => `${router.tls === true ? "https" : "http"}://${host}${path}`;

const exactHostOf = (router: NodeJSON, host: string): string | undefined => (namesHostExactly(router, host) ? host : undefined);

const namesHostExactly = (router: NodeJSON, host: string): boolean => exactHostsOf(router).includes(host);

// The way's first path if the rule names it as it is; the root if it names none.
const exactPathOf = (router: NodeJSON, paths: readonly string[]): string | undefined => exactPathsOf(router, paths.slice(0, 1))[0];

// The host names a request reaching the router can have, wildcards left out.
const exactHostsOf = (router: NodeJSON): readonly string[] =>
  ((router.effectiveHosts ?? router).hosts ?? []).filter((name) => !name.startsWith("*"));

/** The URLs the trace form suggests on the entrypoint, each once, sorted. */
export const urlSuggestions = (model: Model, entryPoint: string): readonly string[] => {
  const urls = model.cards.flatMap((card) => card.ways.filter(isOn(entryPoint)).filter(isRoot).flatMap((way) => urlsOf(model, card.host, way)));
  return [...new Set(urls)].toSorted();
};

const isOn = (entryPoint: string) => (way: Way): boolean => way.entryPoint?.name === entryPoint;

// A child's URL needs its parents' scheme and paths, which the graph doesn't
// give it; its root's suggestions already name the host.
const isRoot = (way: Way): boolean => way.row.depth === 0;

// The host, if the rule names it as it is, with each path the rule names as
// it is, or its root when the way names no path.
const urlsOf = (lookups: Lookups, host: string, way: Way): readonly string[] => {
  const router = lookups.nodes.get(way.row.router);
  if (router === undefined || !namesHostExactly(router, host)) return [];
  return exactPathsOf(router, way.paths).map((path) => urlOf(router, host, path));
};

const exactPathsOf = (router: NodeJSON, paths: readonly string[]): readonly string[] =>
  paths.length === 0 ? ["/"] : paths.filter((path) => (router.paths ?? []).includes(path));
