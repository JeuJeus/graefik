// Pure: the Lanes tab: per entrypoint, its routers in the order Traefik
// tries them (the graph's column: plain, then TLS, children under their
// parent), each with the routers it ties with.
import type { GraphJSON, NodeJSON, TieJSON } from "../model/graph.ts";
import { type Row, rows } from "../model/rows.ts";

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

export const lanes = (graph: GraphJSON): readonly Lane[] => {
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  const placed = rows(graph).flatMap((row) => {
    const router = byId.get(row.router);
    return router === undefined ? [] : [{ row, router }];
  });
  const redirecting = graph.nodes.filter((node) => node.kind === "entrypoint" && node.redirectTo !== undefined).map((node) => node.id);
  const entryPoints = [...new Set([...placed.flatMap(({ row }) => row.entryPoint ?? []), ...redirecting])].flatMap((id) => byId.get(id) ?? []);
  return entryPoints.map((entryPoint) => ({
    entryPoint,
    ...(entryPoint.redirectTo === undefined ? {} : { redirectsTo: byId.get(entryPoint.redirectTo)?.name ?? entryPoint.redirectTo }),
    routes: placed.filter(({ row }) => row.entryPoint === entryPoint.id).map((each) => routeOf(graph, entryPoint, each)),
  }));
};

const routeOf = (graph: GraphJSON, entryPoint: NodeJSON, { row, router }: Placed): Route => {
  const orders = row.depth === 0 ? rootOrders(graph, entryPoint) : (graph.childOrders ?? []);
  return {
    row,
    router,
    tiedWith: partnersOf(router.id, orders.flatMap((order) => order.ties ?? [])).map(nameOf(graph)),
    precedenceWith: partnersOf(router.id, orders.flatMap((order) => order.precedenceTies ?? [])).map(nameOf(graph)),
  };
};

const rootOrders = (graph: GraphJSON, entryPoint: NodeJSON): readonly Ties[] =>
  (graph.routerOrders ?? []).filter((order) => order.entryPoint === entryPoint.id);

const nameOf = (graph: GraphJSON) => (id: string): string => graph.nodes.find((node) => node.id === id)?.name ?? id;

const partnersOf = (id: string, ties: readonly TieJSON[]): readonly string[] =>
  ties.flatMap((tie) => (tie.first === id ? [tie.second] : tie.second === id ? [tie.first] : []));

/** What a route's row says beside its rule: TLS, and the routers it ties with. */
export const routeNotes = (route: Route): readonly string[] => [
  ...(route.router.tls === true ? ["TLS"] : []),
  ...route.tiedWith.map((other) => `same priority as ${other}: which Traefik tries first is undefined`),
  ...route.precedenceWith.map((other) => `order against ${other} only by the assumed providers.precedence`),
];
