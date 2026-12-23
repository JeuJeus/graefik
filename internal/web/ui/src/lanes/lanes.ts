// Pure: the Lanes tab: per entrypoint, its routers in the order Traefik
// tries them (the graph's column: plain, then TLS, children under their
// parent), each with the routers it ties with.
import { type GraphJSON, nameOfNode, type NodeJSON, type TieJSON } from "../model/graph.ts";
import type { Lookups } from "../model/lookups.ts";
import type { Row } from "../model/rows.ts";

/** A router on a lane, with the routers whose order against it Traefik leaves undefined or decides only by provider precedence. */
export type Route = {
  readonly row: Row;
  readonly router: NodeJSON;
  readonly tiedWith: readonly string[];
  readonly precedenceWith: readonly string[];
};

/** One entrypoint's lane: where it redirects everything, if it does, then its routers. */
export type Lane = { readonly entryPoint: NodeJSON; readonly redirectsTo?: string; readonly routes: readonly Route[] };

// The tie lists a router's order may hold, as a root or as a child.
type Ties = { readonly ties?: readonly TieJSON[]; readonly precedenceTies?: readonly TieJSON[] };

type Placed = { readonly row: Row; readonly router: NodeJSON };

export const lanes = (lookups: Lookups): readonly Lane[] => {
  const { graph, rows, nodes } = lookups;
  const placed = rows.flatMap((row) => {
    const router = nodes.get(row.router);
    return router === undefined ? [] : [{ row, router }];
  });
  const redirecting = graph.nodes.filter((node) => node.kind === "entrypoint" && node.redirectTo !== undefined).map((node) => node.id);
  const entryPoints = [...new Set([...placed.flatMap(({ row }) => row.entryPoint ?? []), ...redirecting])].flatMap((id) => nodes.get(id) ?? []);
  return entryPoints.map((entryPoint) => ({
    entryPoint,
    ...(entryPoint.redirectTo === undefined ? {} : { redirectsTo: nameOfNode(nodes, entryPoint.redirectTo) }),
    routes: placed.filter(({ row }) => row.entryPoint === entryPoint.id).map((each) => routeOf(lookups, entryPoint, each)),
  }));
};

const routeOf = ({ graph, nodes }: Lookups, entryPoint: NodeJSON, { row, router }: Placed): Route => {
  const orders = row.depth === 0 ? rootOrders(graph, entryPoint) : (graph.childOrders ?? []);
  return {
    row,
    router,
    tiedWith: partnersOf(router.id, orders.flatMap((order) => order.ties ?? [])).map((id) => nameOfNode(nodes, id)),
    precedenceWith: partnersOf(router.id, orders.flatMap((order) => order.precedenceTies ?? [])).map((id) => nameOfNode(nodes, id)),
  };
};

const rootOrders = (graph: GraphJSON, entryPoint: NodeJSON): readonly Ties[] =>
  (graph.routerOrders ?? []).filter((order) => order.entryPoint === entryPoint.id);

const partnersOf = (id: string, ties: readonly TieJSON[]): readonly string[] =>
  ties.flatMap((tie) => (tie.first === id ? [tie.second] : tie.second === id ? [tie.first] : []));

/** What a route's row says beside its rule: TLS, and the routers it ties with. */
export const routeNotes = (route: Route): readonly string[] => [
  ...(route.router.tls === true ? ["TLS"] : []),
  ...route.tiedWith.map((other) => `same priority as ${other}: which Traefik tries first is undefined`),
  ...route.precedenceWith.map((other) => `order against ${other} only by the assumed providers.precedence`),
];

/**
 * Whether a router's priority is its rule's length, Traefik's default. The API
 * doesn't say whether it was set, so this is all that can be told.
 */
export const isRuleLength = ({ rule, priority }: NodeJSON): boolean =>
  rule !== undefined && priority === String(new TextEncoder().encode(rule).length);

// The most characters shown as they are.
const plainPriorityLength = 6;
// Traefik's largest priority, MaxInt64: every bit of a 64-bit integer set but the sign bit.
const int64Bits = 64n;
const maxPriority = (1n << (int64Bits - 1n)) - 1n;
// Traefik keeps the priorities this close to MaxInt64 for its own routers.
const reservedPriorities = 1000n;

/** A priority as its column shows it: long ones as an expression, near MaxInt64 exactly, else rounded. */
export const priorityLabel = (priority: string): string => {
  if (priority.length <= plainPriorityLength) {
    return priority;
  }
  const below = maxPriority - BigInt(priority);
  return below <= reservedPriorities ? `2⁶³−${String(below + 1n)}` : roundedLabel(Number(priority));
};

const roundedLabel = (priority: number): string => {
  const [mantissa = "", exponent = ""] = priority.toExponential(1).split("e+");
  return `≈${mantissa.replace(/\.0$/, "")}×10${superscript(exponent)}`;
};

const superscript = (digits: string): string => Array.from(digits, (digit) => "⁰¹²³⁴⁵⁶⁷⁸⁹".charAt(Number(digit))).join("");
