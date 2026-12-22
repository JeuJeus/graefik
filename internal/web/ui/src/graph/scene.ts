// Pure: what the SVG shows for a graph: entrypoint boxes,
// router rows and service boxes in columns. Plain descriptions the shell
// turns into elements; Traefik strings only ever become text or aria-label values.
import { type Band, bandsOf } from "./bands.ts";
import { type Columns, columns, entryPointHeight, type Placed, type PlacedRow, rowHeight, serviceHeight } from "./columns.ts";
import { type Gate, gates, riskOf } from "../model/gates.ts";
import { type GraphJSON, nameOfNode, nodeClasses, type NodeJSON } from "../model/graph.ts";
import { entryPointTitle, isRedirecting, zoneText } from "../model/entrypoints.ts";
import { hostChoices, pathChoices } from "../model/matches.ts";
import type { Lookups } from "../model/lookups.ts";
import { parentIndex } from "../model/rows.ts";
import { type Box, boundsOf, type Point } from "./viewport.ts";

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

/** Where a help button goes and what it explains; detail is untrusted text from the API. */
export type Help =
  | { readonly at: Point; readonly topic: "placeholder" }
  | { readonly at: Point; readonly topic: "default-service"; readonly detail: string };

/** An SVG path's data, its known classes, and an optional text beside it. */
export type SceneEdge = {
  readonly path: string;
  // The keys of the boxes it runs from and to.
  readonly ends: readonly [string, string];
  readonly classes: readonly string[];
  readonly label?: { readonly position: Point; readonly text: string; readonly classes: readonly string[] };
};

/** An SVG element without children; the shell creates it with these attributes and text. */
export type Part = {
  readonly tag: "rect" | "text" | "circle";
  readonly attributes: Readonly<Record<string, string>>;
  readonly text?: string;
};

// What a box shows beyond its node's own classes: its parts and extra classes.
type Look = {
  readonly parts: readonly Part[];
  readonly classes: readonly string[];
  readonly label?: string;
  readonly description?: string;
};
type Looks = (node: NodeJSON, box: Box) => Look;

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
    ...redirectsOf(graph, placed.entryPoints)
      .filter((redirect) => redirect.around)
      .map(gutterBox),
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

export const helpBubbleRadius = 8;
// The help button keeps this far from the box's right end and from the box's text.
const helpBubbleClearance = 4;
// The right end of a box that its help button takes.
const helpRoom = 2 * (helpBubbleRadius + helpBubbleClearance);

// A placeholder, and an unused service whose finding says where it comes from.
const helpOf = (graph: GraphJSON, node: NodeJSON, box: Box): Pick<SceneNode, "help"> => {
  const at = { x: box.x + box.width - helpRoom / 2, y: box.y + box.height / 2 };
  if (node.placeholder === true) return { help: { at, topic: "placeholder" } };
  const detail = graph.findings?.find((finding) => finding.check === "unused-service" && finding.node === node.id)?.detail;
  return detail === undefined ? {} : { help: { at, topic: "default-service", detail } };
};

const frame = (box: Box, cornerRadius: number): Part => ({
  tag: "rect",
  attributes: { width: String(box.width), height: String(box.height), rx: String(cornerRadius) },
});

// Where a line of text starts inside its box, and its kind of font.
type Line = { readonly x: number; readonly baseline: number; readonly font: "name" | "sub" };

// Text isn't measured in the pure core: generous estimates per font, in px.
const characterWidths = { name: 7.8, sub: 6.2 } as const;

const text = (line: Line, content: string, box: Box): Part => ({
  tag: "text",
  attributes: { x: String(line.x), y: String(line.baseline), class: line.font },
  text: fitted(content, box.width - 2 * line.x, characterWidths[line.font]),
});

const fitted = (content: string, room: number, characterWidth: number): string => {
  const fits = Math.floor(room / characterWidth);
  return content.length <= fits ? content : `${content.slice(0, Math.max(0, fits - 1))}…`;
};

const boxCornerRadius = 3;
const serviceCornerRadius = 10;

// Where the text of an entrypoint's box and of a row starts, and how far it stays from the right end.
const textInset = 8;

// A baseline this far below a box's middle centres capitals of 11 to 12.5px
// on it, the boxes', labels' and help button's text: their cap height is about 8px.
export const baselineBelowMiddle = 4;

const middleBaseline = (height: number): number => height / 2 + baselineBelowMiddle;

// An entrypoint's three lines, one line height apart around its middle.
const entryPointLineHeight = 13;
const entryPointMiddleBaseline = middleBaseline(entryPointHeight);

const entryPointLines: readonly Line[] = [
  { x: textInset, baseline: entryPointMiddleBaseline - entryPointLineHeight, font: "name" },
  { x: textInset, baseline: entryPointMiddleBaseline, font: "sub" },
  { x: textInset, baseline: entryPointMiddleBaseline + entryPointLineHeight, font: "sub" },
];

const entryPointLook = (nodes: ReadonlyMap<string, NodeJSON>): Looks => (node, box) => ({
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

const rowLine: Line = { x: textInset, baseline: middleBaseline(rowHeight), font: "name" };

const rowLook =
  (lookups: Lookups, item: PlacedRow): Looks =>
  (node, box) => {
    const rowGates = gates(lookups, item.row);
    const pills = pillParts(withinRoom(rowGates, box), box);
    const risk = riskOf(lookups, item.row);
    const labelRoom: Box = { ...box, width: box.width - pills.width };
    return {
      parts: [frame(box, boxCornerRadius), text(rowLine, rowLabel(node), labelRoom), ...pills.parts],
      classes: risk === undefined ? [] : [`risk-${risk}`],
      label: [rowLabel(node), ...rowGates.map((gate) => gate.label)].join(", "),
      description: node.name,
    };
  };

// Pills line up right to left from the row's right end.
const pill = { height: 14, gap: 4, margin: 4, padding: 5, characterWidth: 5.9, baseline: 10.5, maxCharacters: 18, cornerRadius: 2 } as const;

// The label keeps this much of the row; gates that would take it are counted in a "+N" pill.
const labelMinimum = 150;

// The last gates that fit, behind a pill counting the earlier ones: a row's own gates, its login or the lack of one, come last.
const withinRoom = (rowGates: readonly Gate[], box: Box): readonly Gate[] => {
  const room = box.width - pill.margin - labelMinimum;
  const widthOf = (some: readonly Gate[]): number => some.reduce((sum, gate) => sum + sizedPill(gate).width + pill.gap, 0);
  if (widthOf(rowGates) <= room) return rowGates;
  const kept = rowGates.map((_, dropped) => rowGates.slice(dropped + 1)).find((tail) => widthOf([moreGate(rowGates.length - tail.length), ...tail]) <= room) ?? [];
  return [moreGate(rowGates.length - kept.length), ...kept];
};

const moreGate = (count: number): Gate => ({ label: `+${String(count)}`, classes: ["more"] });

type SizedPill = { readonly gate: Gate; readonly label: string; readonly width: number };

const pillParts = (rowGates: readonly Gate[], box: Box): { readonly parts: readonly Part[]; readonly width: number } => {
  const sized = rowGates.map(sizedPill);
  const total = sized.reduce((sum, sizedOne) => sum + sizedOne.width + pill.gap, 0);
  const y = (box.height - pill.height) / 2;
  const laidOut = sized.reduce<{ readonly left: number; readonly parts: readonly Part[] }>(
    (soFar, { gate, label, width }) => ({
      left: soFar.left + width + pill.gap,
      parts: [...soFar.parts, ...pillOf(gate, label, { x: soFar.left, y, width, height: pill.height })],
    }),
    { left: box.width - pill.margin - total + pill.gap, parts: [] },
  );
  return { parts: laidOut.parts, width: total + pill.margin };
};

const sizedPill = (gate: Gate): SizedPill => {
  const label = fitted(gate.label, pill.maxCharacters * pill.characterWidth, pill.characterWidth);
  return { gate, label, width: label.length * pill.characterWidth + 2 * pill.padding };
};

const pillOf = (gate: Gate, label: string, at: Box): readonly Part[] => [
  {
    tag: "rect",
    attributes: { ...boxAttributes(at), rx: String(pill.cornerRadius), class: ["pill", ...gate.classes].join(" ") },
  },
  {
    tag: "text",
    attributes: { x: String(at.x + pill.padding), y: String(at.y + pill.baseline), class: "pill-text" },
    text: label,
  },
];

const boxAttributes = (box: Box): Readonly<Record<string, string>> => ({
  x: String(box.x),
  y: String(box.y),
  width: String(box.width),
  height: String(box.height),
});

// The first host and path the rule matches, and how many more it does.
const rowLabel = (node: NodeJSON): string => {
  if (isRuleUnread(node)) return node.name;
  const [hosts, paths] = [hostChoices(node), pathChoices(node)];
  const more = hosts.length - 1 + paths.length - 1;
  return `${hosts[0] ?? ""}${paths[0] ?? ""}${more > 0 ? ` +${String(more)}` : ""}`;
};

const isRuleUnread = (node: NodeJSON): boolean => (node.ruleError ?? "") !== "";

const serviceLine: Line = { x: 10, baseline: middleBaseline(serviceHeight), font: "name" };

// Beside the box, outside it: nothing in it is cut short for the note.
const unusedNoteGap = 8;

const serviceLook =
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
const unusedNoteBox = (box: Box): Box => ({
  x: box.x + box.width + unusedNoteGap,
  y: box.y,
  width: unusedText.length * characterWidths.sub,
  height: box.height,
});

const edgesOf = ({ graph, servicesOf }: Lookups, placed: Columns): readonly SceneEdge[] => {
  const entryPoints = new Map(placed.entryPoints.map((item) => [item.id, item]));
  const services = new Map(placed.services.map((item) => [item.id, item]));
  const depths = placed.rows.map((item) => item.row.depth);
  return [
    ...placed.rows.flatMap((item, i) => [
      ...incoming(item, parentRow(placed.rows, depths, i), entryPoints),
      ...(servicesOf.get(item.row.router) ?? []).flatMap((service) => toService(item, services.get(service))),
    ]),
    ...redirectsOf(graph, placed.entryPoints).map(redirectEdge),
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

// A line where the redirecting entrypoint's box meets its target's, named;
// when other boxes lie between, round them in a gutter left of the column.
const redirectInset = 24;
const redirectLabelOffset: Point = { x: 8, y: baselineBelowMiddle };
// Distances left of the entrypoint column: the line, the middle of its
// upright label, and the gutter's whole width.
const gutter = { line: 12, label: 22, width: 30 } as const;

type Redirect = { readonly from: Box; readonly to: Box; readonly ends: SceneEdge["ends"]; readonly around: boolean };

const redirectsOf = (graph: GraphJSON, placedEntryPoints: readonly Placed[]): readonly Redirect[] => {
  const entryPoints = new Map(placedEntryPoints.map((item) => [item.id, item]));
  const boxes = placedEntryPoints.map((item) => item.box);
  return graph.nodes.flatMap((node) => {
    const [from, to] = [entryPoints.get(node.id), entryPoints.get(node.redirectTo ?? "")];
    return node.kind !== "entrypoint" || from === undefined || to === undefined
      ? []
      : [{ from: from.box, to: to.box, ends: [from.id, to.id], around: hasBoxBetween(from.box, to.box, boxes) }];
  });
};

const hasBoxBetween = (from: Box, to: Box, boxes: readonly Box[]): boolean => {
  const [top, bottom] = [Math.min(from.y, to.y), Math.max(from.y, to.y)];
  return boxes.some((box) => box.y > top && box.y < bottom);
};

const redirectEdge = (redirect: Redirect): SceneEdge => (redirect.around ? aroundEdge(redirect) : straightEdge(redirect));

const straightEdge = ({ from, to, ends }: Redirect): SceneEdge => {
  const x = from.x + redirectInset;
  const [start, end] = from.y < to.y ? [from.y + from.height, to.y] : [from.y, to.y + to.height];
  const position = { x: x + redirectLabelOffset.x, y: (start + end) / 2 + redirectLabelOffset.y };
  return { path: `M${xy({ x, y: start })} L${xy({ x, y: end })}`, ends, classes: ["redirect"], label: { position, text: "redirects", classes: [] } };
};

const aroundEdge = ({ from, to, ends }: Redirect): SceneEdge => {
  const [start, end] = [leftMiddle(from), leftMiddle(to)];
  const x = from.x - gutter.line;
  const position = { x: from.x - gutter.label, y: (start.y + end.y) / 2 };
  return {
    path: `M${xy(start)} L${xy({ x, y: start.y })} L${xy({ x, y: end.y })} L${xy(end)}`,
    ends,
    classes: ["redirect"],
    label: { position, text: "redirects", classes: ["upright"] },
  };
};

const gutterBox = ({ from, to }: Redirect): Box => {
  const [top, bottom] = [Math.min(from.y, to.y), Math.max(from.y + from.height, to.y + to.height)];
  return { x: from.x - gutter.width, y: top, width: gutter.width, height: bottom - top };
};

const rightMiddle = (box: Box): Point => ({ x: box.x + box.width, y: box.y + box.height / 2 });
const leftMiddle = (box: Box): Point => ({ x: box.x, y: box.y + box.height / 2 });

// A curve leaving to the right and entering from the left.
const curve = (from: Point, to: Point): string => {
  const middle = (from.x + to.x) / 2;
  return `M${xy(from)} C${xy({ x: middle, y: from.y })} ${xy({ x: middle, y: to.y })} ${xy(to)}`;
};

const xy = (point: Point): string => `${String(point.x)},${String(point.y)}`;

/** The entrypoints in the order the graph draws them, top to bottom. */
export const drawnEntryPoints = ({ nodes }: Lookups, drawn: Scene): readonly NodeJSON[] =>
  drawn.nodes.toSorted((a, b) => a.box.y - b.box.y).flatMap((drawnNode) => entryPointsWithId(nodes, drawnNode.id));

const entryPointsWithId = (nodes: ReadonlyMap<string, NodeJSON>, id: string): readonly NodeJSON[] => {
  const node = nodes.get(id);
  return node?.kind === "entrypoint" ? [node] : [];
};
