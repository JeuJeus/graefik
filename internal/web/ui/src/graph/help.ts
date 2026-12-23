// Pure: the button that explains a box, and the room it takes there.
import type { GraphJSON, NodeJSON } from "../model/graph.ts";
import { type Box, centreY, type Point } from "./viewport.ts";

/** Where a help button goes and what it explains; detail is untrusted text from the API. */
export type Help =
  | { readonly at: Point; readonly topic: "placeholder" }
  | { readonly at: Point; readonly topic: "default-service"; readonly detail: string };

export const helpBubbleRadius = 8;
// The help button keeps this far from the box's right end and from the box's text.
const helpBubbleClearance = 4;
// The right end of a box that its help button takes.
export const helpRoom = 2 * (helpBubbleRadius + helpBubbleClearance);

// A placeholder, and an unused service whose finding says where it comes from.
export const helpOf = (graph: GraphJSON, node: NodeJSON, box: Box): { readonly help?: Help } => {
  const at = { x: box.x + box.width - helpRoom / 2, y: centreY(box) };
  if (node.placeholder === true) return { help: { at, topic: "placeholder" } };
  const detail = graph.findings?.find((finding) => finding.check === "unused-service" && finding.node === node.id)?.detail;
  return detail === undefined ? {} : { help: { at, topic: "default-service", detail } };
};
