// Pure: what the SVG shows for a graph, put together from its parts: zone
// bands, entrypoint boxes, router rows and service boxes in columns, and the
// edges between them. Plain descriptions the shell turns into elements;
// Traefik strings only ever become text or aria-label values.
import { type GraphJSON, nodeClasses, type NodeJSON } from "../model/graph.ts";
import type { Lookups } from "../model/lookups.ts";
import { type Band, bandsOf } from "./bands.ts";
import { columns } from "./columns.ts";
import { edgesOf } from "./edges.ts";
import { entryPointLook } from "./entrypoint-box.ts";
import { type Help, helpOf } from "./help.ts";
import type { Columns, Placed } from "./placed.ts";
import { redirectGutters } from "./redirects.ts";
import { rowLook } from "./row-box.ts";
import type { Look, Looks, Part, SceneEdge } from "./scene-types.ts";
import { serviceLook, unusedNoteBox } from "./service-box.ts";
import { type Box, boundsOf } from "./viewport.ts";

export type Scene = {
  readonly bands: readonly Band[];
  readonly nodes: readonly SceneNode[];
  readonly edges: readonly SceneEdge[];
  readonly bounds: Box;
};

/** A node's box, with the box's parts drawn relative to its top left. */
export type SceneNode = {
  readonly id: string;
  // Unique in the drawing, unlike id: a router is a row on each of its entrypoints.
  readonly key: string;
  readonly name: string;
  // What assistive technology reads: the box's visible text, so the name carries it (WCAG 2.5.3).
  readonly label: string;
  // What the label leaves out: the router's own name behind its host.
  readonly description?: string;
  readonly box: Box;
  readonly classes: readonly string[];
  readonly parts: readonly Part[];
  // The button that explains the box, for boxes that need it.
  readonly help?: Help;
};

export const scene = (lookups: Lookups): Scene => {
  const { graph, nodes } = lookups;
  const placed = columns(lookups);
  const draw = (id: string, item: Placed, looks: Looks): readonly SceneNode[] => {
    const node = nodes.get(id);
    return node === undefined ? [] : [{ ...toSceneNode(node, item, looks(node, item.box)), ...helpOf(graph, node, item.box) }];
  };
  const used = new Set(graph.edges.map((edge) => edge.to));
  return {
    bands: bandsOf(lookups, placed.rows),
    nodes: [
      ...placed.entryPoints.flatMap((item) => draw(item.id, item, entryPointLook(nodes))),
      ...placed.rows.flatMap((item) => draw(item.row.router, item, rowLook(lookups, item))),
      ...placed.services.flatMap((item) => draw(item.id, item, serviceLook(graph, used.has(item.id)))),
    ],
    edges: edgesOf(lookups, placed),
    bounds: sceneBounds(graph, placed, used),
  };
};

// Every box, every note beside an unused service, and every gutter a redirect runs in.
const sceneBounds = (graph: GraphJSON, placed: Columns, used: ReadonlySet<string>): Box =>
  boundsOf([
    ...[...placed.entryPoints, ...placed.rows, ...placed.services].map((item) => item.box),
    ...placed.services.filter((item) => !used.has(item.id)).map((item) => unusedNoteBox(item.box)),
    ...redirectGutters(graph, placed.entryPoints),
  ]);

const toSceneNode = (node: NodeJSON, { id: key, box }: Placed, look: Look): SceneNode => ({
  id: node.id,
  name: node.name,
  label: look.label ?? node.name,
  ...(look.description === undefined ? {} : { description: look.description }),
  key,
  box,
  classes: [...nodeClasses(node), ...look.classes],
  parts: look.parts,
});
