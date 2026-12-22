// Pure: the /api/graph JSON, validated at the boundary, and what follows from it.
import {
  type ChildOrderJSON,
  type EdgeJSON,
  type FindingJSON,
  type GraphJSON,
  type HostsJSON,
  kindValues,
  type MiddlewareJSON,
  type NodeJSON,
  type RouterOrderJSON,
  type TieJSON,
  type WayJSON,
} from "./api.gen.ts";
import { type Check, isBoolean, isNumber, isString, listOf, oneOf, optional, optionalStrings, shaped } from "./checks.ts";

// The JSON of GET /api/graph; its types are generated from the Go types (internal/response).
export type { ChildOrderJSON, EdgeJSON, FindingJSON, GraphJSON, HostsJSON, MiddlewareJSON, NodeJSON, RouterOrderJSON, TieJSON, WayJSON } from "./api.gen.ts";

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

const isHostsJSON = shaped<HostsJSON>({ hosts: optionalStrings, hostPatterns: optionalStrings, anyHost: optional(isBoolean) });

const isWayJSON = shaped<WayJSON>({ entryPoint: isString, guard: isString });

const isNodeJSON = shaped<NodeJSON>({
  id: isString,
  kind: oneOf(kindValues),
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
  servers: optionalStrings,
  placeholder: optional(isBoolean),
});

const isEdgeJSON = shaped<EdgeJSON>({ from: isString, to: isString });

const isMiddlewareJSON = shaped<MiddlewareJSON>({
  name: isString,
  type: isString,
  status: optional(isString),
  sourceRanges: optionalStrings,
  chain: optionalStrings,
  role: optional(isString),
});

const isTieJSON = shaped<TieJSON>({ first: isString, second: isString });

const isRouterOrderJSON = shaped<RouterOrderJSON>({
  entryPoint: isString,
  tls: optional(isBoolean),
  routers: listOf(isString),
  ties: optional(listOf(isTieJSON)),
  precedenceTies: optional(listOf(isTieJSON)),
});

const isChildOrderJSON = shaped<ChildOrderJSON>({
  parent: isString,
  routers: listOf(isString),
  ties: optional(listOf(isTieJSON)),
  precedenceTies: optional(listOf(isTieJSON)),
});

const isFindingJSON = shaped<FindingJSON>({
  check: optional(isString),
  level: isString,
  node: isString,
  router: optional(isString),
  hosts: optionalStrings,
  hostPatterns: optionalStrings,
  anyHost: optional(isBoolean),
  title: isString,
  detail: optional(isString),
});

const isGraphJSON = (value: unknown): value is GraphJSON =>
  shaped<GraphJSON>({
    nodes: listOf(isNodeJSON),
    edges: listOf(isEdgeJSON),
    middlewares: optional(listOf(isMiddlewareJSON)),
    routerOrders: optional(listOf(isRouterOrderJSON)),
    childOrders: optional(listOf(isChildOrderJSON)),
    findings: optional(listOf(isFindingJSON)),
  })(value);
