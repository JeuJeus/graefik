// Pure: the /api/graph JSON, validated at the boundary, and what follows from it.
import { type Check, isBoolean, isNumber, isString, listOf, optional, optionalStrings, shaped } from "./checks.ts";

/** JSON contract of GET /api/graph. */
export type GraphJSON = {
  readonly nodes: readonly NodeJSON[];
  readonly edges: readonly EdgeJSON[];
  readonly middlewares?: readonly MiddlewareJSON[];
  readonly routerOrders?: readonly RouterOrderJSON[];
  readonly childOrders?: readonly ChildOrderJSON[];
  readonly findings?: readonly FindingJSON[];
};

/** Something an operator should look at, about the node it names; check tells its kind. */
export type FindingJSON = {
  readonly check?: string;
  readonly level: string;
  readonly node: string;
  readonly title: string;
  readonly detail?: string;
};

export type NodeJSON = {
  readonly id: string;
  readonly kind: string;
  readonly name: string;
  readonly status?: string;
  readonly middlewares?: readonly string[];
  readonly errors?: readonly string[];
  // entrypoints
  readonly address?: string;
  readonly zone?: string;
  readonly zoneSource?: string;
  readonly redirectTo?: string;
  // routers
  readonly rule?: string;
  readonly ruleError?: string;
  // Decimal text: a JSON number would lose precision near MaxInt64. Display only;
  // the order comes from routerOrders.
  readonly priority?: string;
  readonly tls?: boolean;
  readonly entryPointMiddlewares?: number;
  readonly hosts?: readonly string[];
  readonly hostPatterns?: readonly string[];
  readonly anyHost?: boolean;
  // Child routers only: their hosts as their parents narrow them; none named
  // and not any host means no request reaches the child.
  readonly effectiveHosts?: HostsJSON;
  readonly paths?: readonly string[];
  readonly pathPatterns?: readonly string[];
  readonly anyPath?: boolean;
  readonly ways?: readonly WayJSON[];
  readonly entryPointRedirect?: boolean;
  // services: no request ever reaches it
  readonly placeholder?: boolean;
};

export type HostsJSON = { readonly hosts?: readonly string[]; readonly hostPatterns?: readonly string[]; readonly anyHost?: boolean };

/** An entrypoint a request reaches a router's service through, and what first stops it there. */
export type WayJSON = { readonly entryPoint: string; readonly guard: string };

export type MiddlewareJSON = { readonly name: string; readonly type: string; readonly role?: string };

/**
 * The order an entrypoint tries its plain or its TLS root routers in, by router
 * name; ties are pairs Traefik leaves in undefined order, precedence ties pairs
 * ordered only by the assumed default providers.precedence.
 */
export type RouterOrderJSON = {
  readonly entryPoint: string;
  readonly tls?: boolean;
  readonly routers: readonly string[];
  readonly ties?: readonly TieJSON[];
  readonly precedenceTies?: readonly TieJSON[];
};

/** The order a parent router tries its children in, once its own rule matched; ties as in RouterOrderJSON. */
export type ChildOrderJSON = {
  readonly parent: string;
  readonly routers: readonly string[];
  readonly ties?: readonly TieJSON[];
  readonly precedenceTies?: readonly TieJSON[];
};

/** Two routers of equal priority that may match the same request. */
export type TieJSON = { readonly first: string; readonly second: string };

export type EdgeJSON = {
  readonly from: string;
  readonly to: string;
};

// Classes drive styling, so only these known values may become one.
/** The name of the node with this id, or the id itself when the graph has no such node. */
export const nameOfNode = (graph: GraphJSON, id: string): string => nodeById(graph, id)?.name ?? id;

export const nodeById = (graph: GraphJSON, id: string): NodeJSON | undefined => graph.nodes.find((node) => node.id === id);

export const knownClasses: ReadonlySet<string> = new Set([
  "entrypoint",
  "router",
  "service",
  "placeholder",
  "warning",
  "disabled",
  "unknown",
  "zone-public",
  "zone-lan",
  "zone-unknown",
]);

/** The classes that style a node: its kind, a placeholder, a router's status other than enabled, an entrypoint's zone — known values only. */
export const nodeClasses = (node: NodeJSON): readonly string[] =>
  [node.kind, placeholderClass(node), statusClass(node), zoneClass(node)].filter(isKnownClass);

const placeholderClass = (node: NodeJSON): string | undefined => (node.placeholder === true ? "placeholder" : undefined);

const zoneClass = (node: NodeJSON): string | undefined =>
  node.kind === "entrypoint" && node.zone !== undefined ? `zone-${node.zone}` : undefined;

// Only routers are styled by status.
const statusClass = (node: NodeJSON): string | undefined => (node.kind === "router" ? node.status : undefined);

const isKnownClass = (value: string | undefined): value is string =>
  value !== undefined && knownClasses.has(value);

/** Validates untrusted JSON as the /api/graph shape; undefined if it isn't. */
export const parseGraphJSON = (value: unknown): GraphJSON | undefined => (isGraphJSON(value) ? value : undefined);

// An int64 sent as text, since a JSON number would lose precision.
const isIntegerText: Check<string> = (value): value is string => typeof value === "string" && /^-?\d+$/.test(value);

const isHostsJSON = shaped({ hosts: optionalStrings, hostPatterns: optionalStrings, anyHost: optional(isBoolean) });

const isWayJSON = shaped({ entryPoint: isString, guard: isString });

const isNodeJSON = shaped({
  id: isString,
  kind: isString,
  name: isString,
  status: optional(isString),
  middlewares: optionalStrings,
  errors: optionalStrings,
  address: optional(isString),
  zone: optional(isString),
  zoneSource: optional(isString),
  redirectTo: optional(isString),
  rule: optional(isString),
  ruleError: optional(isString),
  priority: optional(isIntegerText),
  tls: optional(isBoolean),
  entryPointMiddlewares: optional(isNumber),
  hosts: optionalStrings,
  hostPatterns: optionalStrings,
  anyHost: optional(isBoolean),
  effectiveHosts: optional(isHostsJSON),
  paths: optionalStrings,
  pathPatterns: optionalStrings,
  anyPath: optional(isBoolean),
  ways: optional(listOf(isWayJSON)),
  entryPointRedirect: optional(isBoolean),
  placeholder: optional(isBoolean),
});

const isEdgeJSON = shaped({ from: isString, to: isString });

const isMiddlewareJSON = shaped({ name: isString, type: isString, role: optional(isString) });

const isTieJSON = shaped({ first: isString, second: isString });

const isRouterOrderJSON = shaped({
  entryPoint: isString,
  tls: optional(isBoolean),
  routers: listOf(isString),
  ties: optional(listOf(isTieJSON)),
  precedenceTies: optional(listOf(isTieJSON)),
});

const isChildOrderJSON = shaped({
  parent: isString,
  routers: listOf(isString),
  ties: optional(listOf(isTieJSON)),
  precedenceTies: optional(listOf(isTieJSON)),
});

const isFindingJSON = shaped({
  check: optional(isString),
  level: isString,
  node: isString,
  title: isString,
  detail: optional(isString),
});

const isGraphJSON = (value: unknown): value is GraphJSON =>
  shaped({
    nodes: listOf(isNodeJSON),
    edges: listOf(isEdgeJSON),
    middlewares: optional(listOf(isMiddlewareJSON)),
    routerOrders: optional(listOf(isRouterOrderJSON)),
    childOrders: optional(listOf(isChildOrderJSON)),
    findings: optional(listOf(isFindingJSON)),
  })(value);
