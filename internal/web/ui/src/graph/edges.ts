// Pure: the edges from an entrypoint or a parent row to a row, from a row to
// its services, and the redirect lines between entrypoints.
import type { Lookups } from "../model/lookups.ts";
import { parentIndex } from "../model/rows.ts";
import { curve, leftMiddle, rightMiddle, xy } from "./paths.ts";
import type { Columns, Placed, PlacedRow } from "./placed.ts";
import { redirectEdges } from "./redirects.ts";
import type { SceneEdge } from "./scene-types.ts";
import type { Box } from "./viewport.ts";

export const edgesOf = ({ graph, servicesOf }: Lookups, placed: Columns): readonly SceneEdge[] => {
  const entryPoints = new Map(placed.entryPoints.map((item) => [item.id, item]));
  const services = new Map(placed.services.map((item) => [item.id, item]));
  const depths = placed.rows.map((item) => item.row.depth);
  return [
    ...placed.rows.flatMap((item, i) => [
      ...incoming(item, parentRow(placed.rows, depths, i), entryPoints),
      ...(servicesOf.get(item.row.router) ?? []).flatMap((service) => toService(item, services.get(service))),
    ]),
    ...redirectEdges(graph, placed.entryPoints),
  ];
};

const parentRow = (placedRows: readonly PlacedRow[], depths: readonly number[], index: number): PlacedRow | undefined => {
  const parent = parentIndex(depths, index);
  return parent === undefined ? undefined : placedRows[parent];
};

// A root row is reached from its entrypoint; a child from its parent.
const incoming = (item: PlacedRow, parent: PlacedRow | undefined, entryPoints: ReadonlyMap<string, Placed>): readonly SceneEdge[] => {
  if (item.row.depth > 0) {
    return parent === undefined ? [] : [plainEdge(parent, item, hanging(parent.box, item.box))];
  }
  const entryPoint = item.row.entryPoint === undefined ? undefined : entryPoints.get(item.row.entryPoint);
  return entryPoint === undefined ? [] : [plainEdge(entryPoint, item, curve(rightMiddle(entryPoint.box), leftMiddle(item.box)))];
};

const toService = (row: Placed, service: Placed | undefined): readonly SceneEdge[] =>
  service === undefined ? [] : [plainEdge(row, service, curve(rightMiddle(row.box), leftMiddle(service.box)))];

const plainEdge = (from: Placed, to: Placed, path: string): SceneEdge => ({ path, ends: [from.id, to.id], classes: [] });

// Down the parent's left margin, then across to the child.
const hanging = (parent: Box, child: Box): string => {
  const x = parent.x + (child.x - parent.x) / 2;
  const end = leftMiddle(child);
  return `M${xy({ x, y: parent.y + parent.height })} L${xy({ x, y: end.y })} L${xy(end)}`;
};
