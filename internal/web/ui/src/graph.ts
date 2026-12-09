// Pure transformation of the /api/graph JSON into Cytoscape elements.
// Strings from Traefik only ever go into `data` (drawn on a canvas, never HTML).

/** JSON contract of GET /api/graph. */
export type GraphJSON = {
  readonly nodes: readonly NodeJSON[];
  readonly edges: readonly EdgeJSON[];
};

export type NodeJSON = {
  readonly id: string;
  readonly kind: string;
  readonly name: string;
  readonly status?: string;
  readonly middlewares?: readonly string[];
  readonly errors?: readonly string[];
};

export type EdgeJSON = {
  readonly from: string;
  readonly to: string;
};

export type NodeElement = {
  readonly group: "nodes";
  readonly data: { readonly id: string; readonly label: string };
  readonly classes: readonly string[];
};

export type EdgeElement = {
  readonly group: "edges";
  readonly data: { readonly id: string; readonly source: string; readonly target: string };
};

export type Element = NodeElement | EdgeElement;

// Classes drive styling, so only these known values may become one.
export const knownClasses: ReadonlySet<string> = new Set([
  "entrypoint",
  "router",
  "service",
  "enabled",
  "warning",
  "disabled",
  "unknown",
]);

export const toElements = (graph: GraphJSON): readonly Element[] => [
  ...graph.nodes.map(toNode),
  ...graph.edges.map(toEdge),
];

const toNode = (node: NodeJSON): NodeElement => ({
  group: "nodes",
  data: { id: node.id, label: node.name },
  classes: nodeClasses(node),
});

/** The classes that style a node: its kind and, for routers, its status — known values only. */
export const nodeClasses = (node: NodeJSON): readonly string[] => [node.kind, statusClass(node)].filter(isKnownClass);

// Only routers are coloured by status; other kinds keep their kind colour.
const statusClass = (node: NodeJSON): string | undefined => (node.kind === "router" ? node.status : undefined);

const toEdge = (edge: EdgeJSON): EdgeElement => ({
  group: "edges",
  data: { id: edgeId(edge), source: edge.from, target: edge.to },
});

// Node ids start with their kind ("router:..."), never "edge:"; the JSON array
// keeps the two ends apart whatever characters Traefik names contain.
const edgeId = (edge: EdgeJSON): string => `edge:${JSON.stringify([edge.from, edge.to])}`;

const isKnownClass = (value: string | undefined): value is string =>
  value !== undefined && knownClasses.has(value);

/** A router Traefik does not route through as configured, and why. */
export type Problem = {
  readonly router: string;
  readonly status: string;
  readonly errors: readonly string[];
};

export const problems = (graph: GraphJSON): readonly Problem[] =>
  graph.nodes.filter(isProblemRouter).map(toProblem);

const isProblemRouter = (node: NodeJSON): boolean => node.kind === "router" && node.status !== "enabled";

const toProblem = (node: NodeJSON): Problem => ({
  router: node.name,
  status: node.status ?? "unknown",
  errors: node.errors ?? [],
});

/** Validates untrusted JSON as the /api/graph shape; undefined if it isn't. */
export const parseGraphJSON = (value: unknown): GraphJSON | undefined => (isGraphJSON(value) ? value : undefined);

type Check = (value: unknown) => boolean;

const isString: Check = (value) => typeof value === "string";
const optional = (check: Check): Check => (value) => value === undefined || check(value);
const listOf = (check: Check): Check => (value) => Array.isArray(value) && value.every(check);

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// Every listed field must pass its check (unlisted fields are ignored).
const shaped =
  (fields: Readonly<Record<string, Check>>): Check =>
  (value) =>
    isRecord(value) && Object.entries(fields).every(([name, check]) => check(value[name]));

const isNodeJSON = shaped({
  id: isString,
  kind: isString,
  name: isString,
  status: optional(isString),
  middlewares: optional(listOf(isString)),
  errors: optional(listOf(isString)),
});

const isEdgeJSON = shaped({ from: isString, to: isString });

const isGraphJSON = (value: unknown): value is GraphJSON =>
  shaped({ nodes: listOf(isNodeJSON), edges: listOf(isEdgeJSON) })(value);
