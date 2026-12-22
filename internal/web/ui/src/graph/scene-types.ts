// Pure: the types the drawing is described in: what the shell turns into SVG
// elements, and what each kind of box hands the scene to draw it.
import type { NodeJSON } from "../model/graph.ts";
import type { Box, Point } from "./viewport.ts";

/** An SVG element without children; the shell creates it with these attributes and text. */
export type Part = {
  readonly tag: "rect" | "text" | "circle";
  readonly attributes: Readonly<Record<string, string>>;
  readonly text?: string;
};

/** An SVG path's data, its known classes, and an optional text beside it. */
export type SceneEdge = {
  readonly path: string;
  // The keys of the boxes it runs from and to.
  readonly ends: readonly [string, string];
  readonly classes: readonly string[];
  readonly label?: { readonly position: Point; readonly text: string; readonly classes: readonly string[] };
};

// What a box shows beyond its node's own classes: its parts and extra classes.
export type Look = {
  readonly parts: readonly Part[];
  readonly classes: readonly string[];
  readonly label?: string;
  readonly description?: string;
};
export type Looks = (node: NodeJSON, box: Box) => Look;
