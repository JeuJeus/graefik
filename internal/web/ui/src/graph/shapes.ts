// Pure: what every part of the drawing is made of: SVG elements without
// children, lines and boxes' text, and the frame of a box.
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

// Where a line of text starts inside its box, and its kind of font.
export type Line = { readonly x: number; readonly baseline: number; readonly font: "name" | "sub" };

export const frame = (box: Box, cornerRadius: number): Part => ({
  tag: "rect",
  attributes: { width: String(box.width), height: String(box.height), rx: String(cornerRadius) },
});

// Text isn't measured in the pure core: generous estimates per font, in px.
export const characterWidths = { name: 7.8, sub: 6.2 } as const;

export const text = (line: Line, content: string, box: Box): Part => ({
  tag: "text",
  attributes: { x: String(line.x), y: String(line.baseline), class: line.font },
  text: fitted(content, box.width - 2 * line.x, characterWidths[line.font]),
});

export const fitted = (content: string, room: number, characterWidth: number): string => {
  const fits = Math.floor(room / characterWidth);
  return content.length <= fits ? content : `${content.slice(0, Math.max(0, fits - 1))}…`;
};

export const boxCornerRadius = 3;

// Where the text of an entrypoint's box and of a row starts, and how far it stays from the right end.
export const textInset = 8;

// A baseline this far below a box's middle centres capitals of 11 to 12.5px
// on it, the boxes', labels' and help button's text: their cap height is about 8px.
export const baselineBelowMiddle = 4;

export const middleBaseline = (height: number): number => height / 2 + baselineBelowMiddle;
