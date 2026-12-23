// Pure: an entrypoint's box: its name and port, its zone, and its middlewares or redirect.
import { entryPointTitle, isRedirecting, zoneText } from "../model/entrypoints.ts";
import { nameOfNode, type NodeJSON } from "../model/graph.ts";
import { entryPointHeight } from "./columns.ts";
import type { Looks } from "./scene-types.ts";
import { boxCornerRadius, characterWidths, fitted, frame, type Line, middleBaseline, text, textInset } from "./shapes.ts";
import type { Box } from "./viewport.ts";

// An entrypoint's three lines, one line height apart around its middle.
const entryPointLineHeight = 13;
const entryPointMiddleBaseline = middleBaseline(entryPointHeight);

const entryPointLines: readonly Line[] = [
  { x: textInset, baseline: entryPointMiddleBaseline - entryPointLineHeight, font: "name" },
  { x: textInset, baseline: entryPointMiddleBaseline, font: "sub" },
  { x: textInset, baseline: entryPointMiddleBaseline + entryPointLineHeight, font: "sub" },
];

export const entryPointLook = (nodes: ReadonlyMap<string, NodeJSON>): Looks => (node, box) => ({
  label: [entryPointTitle(node), zoneText(node), fullMiddlewaresOf(node, nodes)].join(", "),
  parts: [
    frame(box, boxCornerRadius),
    ...[entryPointTitle(node), zoneText(node), middlewaresOf(node, box, nodes)].flatMap((content, i) => {
      const line = entryPointLines[i];
      return line === undefined ? [] : [text(line, content, box)];
    }),
  ],
  classes: [],
});

const middlewaresOf = (node: NodeJSON, box: Box, nodes: ReadonlyMap<string, NodeJSON>): string => {
  const names = node.middlewares ?? [];
  const characters = Math.floor((box.width - 2 * textInset) / characterWidths.sub);
  return names.length === 0 || isRedirecting(node) ? fullMiddlewaresOf(node, nodes) : namesWithin(names, characters);
};

const fullMiddlewaresOf = (node: NodeJSON, nodes: ReadonlyMap<string, NodeJSON>): string => {
  if (isRedirecting(node)) return `redirect to ${nameOfNode(nodes, node.redirectTo ?? "")}`;
  const names = node.middlewares ?? [];
  return names.length === 0 ? "no middlewares" : names.join(", ");
};

// As many whole names as leave room for ", +N" counting the others.
const namesWithin = (names: readonly string[], characters: number): string => {
  const all = names.join(", ");
  if (all.length <= characters) return all;
  const shown = names.map((_, count) => names.slice(0, count + 1)).filter((some) => `${some.join(", ")}, +${String(names.length - some.length)}`.length <= characters);
  const kept = shown.at(-1) ?? [];
  return kept.length === 0 ? fitted(all, characters * characterWidths.sub, characterWidths.sub) : `${kept.join(", ")}, +${String(names.length - kept.length)}`;
};
