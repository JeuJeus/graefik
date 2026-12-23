// Pure: a service's box: its name, and beside it a note when no router uses it.
import type { GraphJSON, NodeJSON } from "../model/graph.ts";
import { serviceHeight } from "./columns.ts";
import { helpOf, helpRoom } from "./help.ts";
import type { Looks, Part } from "./scene-types.ts";
import { characterWidths, frame, type Line, middleBaseline, text } from "./shapes.ts";
import type { Box } from "./viewport.ts";

const serviceCornerRadius = 10;

const serviceLine: Line = { x: 10, baseline: middleBaseline(serviceHeight), font: "name" };

// Beside the box, outside it: nothing in it is cut short for the note.
const unusedNoteGap = 8;

export const serviceLook =
  (graph: GraphJSON, isUsed: boolean): Looks =>
  (node, box) => ({
    ...(node.placeholder === true ? { label: `${node.name}, placeholder` } : {}),
    parts: [
      frame(box, serviceCornerRadius),
      text(serviceLine, node.name, nameRoom(graph, node, box)),
      ...(isUsed ? [] : [unusedNote(box)]),
    ],
    classes: isUsed ? [] : ["unused"],
  });

const nameRoom = (graph: GraphJSON, node: NodeJSON, box: Box): Box =>
  helpOf(graph, node, box).help === undefined ? box : { ...box, width: box.width - helpRoom };

const unusedText = "unused";

const unusedNote = (box: Box): Part => ({
  tag: "text",
  attributes: { x: String(box.width + unusedNoteGap), y: String(serviceLine.baseline), class: "sub" },
  text: unusedText,
});

// Where the note beside an unused service is written, for the bounds.
export const unusedNoteBox = (box: Box): Box => ({
  x: box.x + box.width + unusedNoteGap,
  y: box.y,
  width: unusedText.length * characterWidths.sub,
  height: box.height,
});
