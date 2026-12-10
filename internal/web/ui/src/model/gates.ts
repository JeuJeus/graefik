// Pure: what guards a router row, as its chips show it: the router's own
// middlewares by role, the gap where a login is missing, and the row's risk.
// Exposure is decided in Go (ways, findings); this only reads it.
import type { FindingJSON, GraphJSON, NodeJSON, WayJSON } from "./graph.ts";
import type { Row } from "./rows.ts";

/** A chip on a row: a middleware by role, or the gap where a login is missing. */
export type Gate = { readonly label: string; readonly classes: readonly string[] };

export type Risk = "danger" | "warn";

const knownRoles: ReadonlySet<string> = new Set(["allow", "ban", "login", "redirect", "other", "missing"]);

export const gates = (graph: GraphJSON, row: Row): readonly Gate[] => {
  const router = routerOf(graph, row);
  if (router === undefined) return [];
  const own = ownGates(graph, router);
  return [...own, ...redirectedGates(router, row, [...entryPointGates(graph, row), ...own]), ...gapGates(graph, router, row)];
};

const redirected: Gate = { label: "redirected", classes: ["role-redirect"] };

// Redirected before the router with no redirect among its gates: the entrypoint's own redirect, named here.
const redirectedGates = (router: NodeJSON, row: Row, shown: readonly Gate[]): readonly Gate[] => {
  const ways = waysOn(router, row);
  const isRedirected = ways.length > 0 && ways.every((way) => way.guard === "redirect");
  return isRedirected && !shown.some((gate) => gate.classes.includes("role-redirect")) ? [redirected] : [];
};

const ownGates = (graph: GraphJSON, router: NodeJSON): readonly Gate[] => {
  const prepended = prependedOf(router);
  return (router.middlewares ?? []).slice(prepended.length).map((name) => {
    const gate = middlewareGate(graph, name);
    return { ...gate, classes: [...gate.classes, ...(prepended.includes(name) ? ["twice"] : [])] };
  });
};

/** The middlewares the row's entrypoint runs before the router's own, by role, marked ep. */
export const entryPointGates = (graph: GraphJSON, row: Row): readonly Gate[] =>
  prependedOf(routerOf(graph, row)).map((name) => entryPointGate(graph, name));

const routerOf = (graph: GraphJSON, row: Row): NodeJSON | undefined => graph.nodes.find((node) => node.id === row.router);

/** A middleware as a chip: its name without the provider, classed by its role. */
export const middlewareGate = (graph: GraphJSON, name: string): Gate => ({
  label: withoutProvider(name),
  classes: [roleClass(graph, name)],
});

/** A middleware the entrypoint runs first, as a chip marked ep. */
export const entryPointGate = (graph: GraphJSON, name: string): Gate => {
  const gate = middlewareGate(graph, name);
  return { ...gate, classes: [...gate.classes, "ep"] };
};

const prependedOf = (router: NodeJSON | undefined): readonly string[] =>
  (router?.middlewares ?? []).slice(0, router?.entryPointMiddlewares ?? 0);

const withoutProvider = (name: string): string => {
  const at = name.lastIndexOf("@");
  return at <= 0 ? name : name.slice(0, at);
};

// Traefik lists missing middlewares too (role "missing"); unlisted ones are missing as well.
const roleClass = (graph: GraphJSON, name: string): string => {
  const role = (graph.middlewares ?? []).find((middleware) => middleware.name === name)?.role ?? "missing";
  return `role-${knownRoles.has(role) ? role : "other"}`;
};

const gapGates = (graph: GraphJSON, router: NodeJSON, row: Row): readonly Gate[] => {
  if (!servesOpenlyOn(router, row)) return [];
  return [{ label: "no login", classes: ["gap", ...(zoneOf(graph, row) === "public" ? ["gap-danger"] : [])] }];
};

// Whether a request reaches the router's service on the row's entrypoint with nothing to stop it.
const servesOpenlyOn = (router: NodeJSON, row: Row): boolean => waysOn(router, row).some((way) => way.guard === "none");

/** The router's ways in through the row's entrypoint. */
export const waysOn = (router: NodeJSON, row: Row): readonly WayJSON[] =>
  (router.ways ?? []).filter((way) => `entrypoint:${way.entryPoint}` === row.entryPoint);

/** Whether a request on the row's entrypoint reaches the router, not redirected before it. */
export const reachesOn = (graph: GraphJSON, row: Row): boolean => {
  const router = routerOf(graph, row);
  return router !== undefined && waysOn(router, row).some((way) => way.guard !== "redirect");
};

const zoneOf = (graph: GraphJSON, row: Row): string =>
  graph.nodes.find((node) => node.id === row.entryPoint)?.zone ?? "unknown";

const bypassChecks: ReadonlySet<string> = new Set(["login-elsewhere", "before-login"]);

export const riskOf = (graph: GraphJSON, row: Row): Risk | undefined => {
  const [openZone, findings] = [openZoneOf(graph, row), findingsOf(graph, row)];
  if (openZone === "public" || findings.some(isBypass)) return "danger";
  return openZone === "unknown" || findings.some(isProblem) ? "warn" : undefined;
};

/** The zone of the row's entrypoint, if the row serves there without a login. */
export const openZoneOf = (graph: GraphJSON, row: Row): string | undefined => {
  const router = routerOf(graph, row);
  return router !== undefined && servesOpenlyOn(router, row) ? zoneOf(graph, row) : undefined;
};

const findingsOf = (graph: GraphJSON, row: Row): readonly FindingJSON[] =>
  (graph.findings ?? []).filter((finding) => finding.node === row.router);

const isBypass = (finding: FindingJSON): boolean => bypassChecks.has(finding.check ?? "");

// Notes may be meant as they are; warnings and errors need a look.
const isProblem = (finding: FindingJSON): boolean => finding.level !== "note";
