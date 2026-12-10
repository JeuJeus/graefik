// Pure: what the SVG shows for a graph, drawn as mock-up D: entrypoint boxes,
// router rows and service boxes in columns. Plain descriptions the shell
// turns into elements; Traefik strings only ever become text or aria-label values.
import { type Columns, columns, type Placed, type PlacedRow } from "./columns.ts";
import { type Gate, gates, riskOf } from "./gates.ts";
import { type GraphJSON, nodeClasses, type NodeJSON } from "./graph.ts";
import type { Box, Point } from "./viewport.ts";

export type Scene = {
  readonly nodes: readonly SceneNode[];
  readonly edges: readonly SceneEdge[];
  readonly bounds: Box;
};

/** A node's box at position (its top left), with the box's parts drawn relative to it. */
export type SceneNode = {
  readonly id: string;
  readonly name: string;
  readonly position: Point;
  readonly classes: readonly string[];
  readonly parts: readonly Part[];
};

/** An SVG path's data, its known classes, and an optional text beside it. */
export type SceneEdge = {
  readonly path: string;
  readonly classes: readonly string[];
  readonly label?: { readonly position: Point; readonly text: string; readonly classes: readonly string[] };
};

/** An SVG element without children; the shell creates it with these attributes and text. */
export type Part = {
  readonly tag: "rect" | "text";
  readonly attributes: Readonly<Record<string, string>>;
  readonly text?: string;
};

// What a box shows beyond its node's own classes: its parts and extra classes.
type Look = { readonly parts: readonly Part[]; readonly classes: readonly string[] };
type Looks = (node: NodeJSON, box: Box) => Look;

export const scene = (graph: GraphJSON): Scene => {
  const placed = columns(graph);
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  const draw = (id: string, box: Box, looks: Looks): readonly SceneNode[] => {
    const node = byId.get(id);
    return node === undefined ? [] : [toSceneNode(node, box, looks(node, box))];
  };
  const used = new Set(graph.edges.map((edge) => edge.to));
  return {
    nodes: [
      ...placed.entryPoints.flatMap((item) => draw(item.id, item.box, entryPointLook)),
      ...placed.rows.flatMap((item) => draw(item.row.router, item.box, rowLook(graph, item))),
      ...placed.services.flatMap((item) => draw(item.id, item.box, serviceLook(used.has(item.id)))),
    ],
    edges: edgesOf(graph, placed),
    bounds: sceneBounds(graph, placed),
  };
};

// Every box, and every gutter a redirect runs in.
const sceneBounds = (graph: GraphJSON, placed: Columns): Box =>
  boundsOf([
    ...[...placed.entryPoints, ...placed.rows, ...placed.services].map((item) => item.box),
    ...redirectsOf(graph, placed.entryPoints)
      .filter((redirect) => redirect.around)
      .map(gutterBox),
  ]);

const toSceneNode = (node: NodeJSON, box: Box, look: Look): SceneNode => ({
  id: node.id,
  name: node.name,
  position: { x: box.x, y: box.y },
  classes: [...nodeClasses(node), ...look.classes],
  parts: look.parts,
});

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

const entryPointLines: readonly Line[] = [
  { x: 8, baseline: 15, font: "name" },
  { x: 8, baseline: 28, font: "sub" },
  { x: 8, baseline: 40, font: "sub" },
];

const entryPointLook: Looks = (node, box) => ({
  parts: [
    frame(box, boxCornerRadius),
    ...[titleOf(node), zoneOf(node), middlewaresOf(node)].flatMap((content, i) => {
      const line = entryPointLines[i];
      return line === undefined ? [] : [text(line, content, box)];
    }),
  ],
  classes: [],
});

const titleOf = (node: NodeJSON): string => `${node.name} ${portOf(node.address ?? "")}`.trim();

const portOf = (address: string): string => {
  const colon = address.lastIndexOf(":");
  return colon < 0 ? "" : address.slice(colon);
};

const zoneNames: Readonly<Record<string, string>> = { public: "Internet", lan: "LAN", unknown: "Unknown reach" };

const zoneOf = (node: NodeJSON): string => {
  const zone = zoneNames[node.zone ?? "unknown"] ?? "Unknown reach";
  return node.zoneSource === "inferred" ? `${zone} (inferred)` : zone;
};

const middlewaresOf = (node: NodeJSON): string => {
  if (node.redirectTo !== undefined && node.redirectTo !== "") return `redirect to ${node.redirectTo}`;
  const names = node.middlewares ?? [];
  return names.length === 0 ? "no middlewares" : names.join(", ");
};

const rowLine: Line = { x: 8, baseline: 17, font: "name" };

const rowLook =
  (graph: GraphJSON, item: PlacedRow): Looks =>
  (node, box) => {
    const pills = pillParts(gates(graph, item.row), box);
    const risk = riskOf(graph, item.row);
    const labelRoom: Box = { ...box, width: box.width - pills.width };
    return {
      parts: [frame(box, boxCornerRadius), text(rowLine, rowLabel(node), labelRoom), ...pills.parts],
      classes: risk === undefined ? [] : [`risk-${risk}`],
    };
  };

// Pills line up right to left from the row's right end.
const pill = { height: 14, gap: 4, margin: 4, padding: 5, characterWidth: 5.4, baseline: 10.5, maxCharacters: 18 } as const;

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
    attributes: { ...boxAttributes(at), rx: "2", class: ["pill", ...gate.classes].join(" ") },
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

const hostChoices = (node: NodeJSON): readonly string[] =>
  choices([...(node.hosts ?? []), ...(node.hostPatterns ?? [])], node.anyHost ?? false, "any host");

const pathChoices = (node: NodeJSON): readonly string[] =>
  choices([...(node.paths ?? []), ...(node.pathPatterns ?? [])], node.anyPath ?? false, "");

// The values a rule names, plus "anything" when it also matches whatever
// the value; only "anything" when it names none.
const choices = (named: readonly string[], matchesAny: boolean, anything: string): readonly string[] =>
  named.length === 0 ? [anything] : [...named, ...(matchesAny ? [anything] : [])];

const serviceLine: Line = { x: 10, baseline: 16, font: "name" };

// Beside the box, outside it: nothing in it is cut short for the note.
const unusedNoteGap = 8;

const serviceLook =
  (isUsed: boolean): Looks =>
  (node, box) => ({
    parts: [
      frame(box, serviceCornerRadius),
      text(serviceLine, node.name, box),
      ...(isUsed ? [] : [unusedNote(box)]),
    ],
    classes: isUsed ? [] : ["unused"],
  });

const unusedNote = (box: Box): Part => ({
  tag: "text",
  attributes: { x: String(box.width + unusedNoteGap), y: String(serviceLine.baseline), class: "sub" },
  text: "unused",
});

const edgesOf = (graph: GraphJSON, placed: Columns): readonly SceneEdge[] => {
  const entryPoints = new Map(placed.entryPoints.map((item) => [item.id, item.box]));
  const services = new Map(placed.services.map((item) => [item.id, item.box]));
  const servicesOf = Map.groupBy(
    graph.edges.filter((edge) => edge.to.startsWith("service:")),
    (edge) => edge.from,
  );
  return [
    ...placed.rows.flatMap((item, i) => [
      ...incoming(item, placed.rows.slice(0, i), entryPoints),
      ...(servicesOf.get(item.row.router) ?? []).flatMap((edge) => toService(item.box, services.get(edge.to))),
    ]),
    ...redirectsOf(graph, placed.entryPoints).map(redirectEdge),
  ];
};

// A root row is reached from its entrypoint; a child from its parent: the
// nearest row above it one level up.
const incoming = (item: PlacedRow, above: readonly PlacedRow[], entryPoints: ReadonlyMap<string, Box>): readonly SceneEdge[] => {
  if (item.row.depth > 0) {
    const parent = above.findLast((candidate) => candidate.row.depth === item.row.depth - 1);
    return parent === undefined ? [] : [plainEdge(hanging(parent.box, item.box))];
  }
  const entryPoint = item.row.entryPoint === undefined ? undefined : entryPoints.get(item.row.entryPoint);
  return entryPoint === undefined ? [] : [plainEdge(curve(rightMiddle(entryPoint), leftMiddle(item.box)))];
};

const toService = (row: Box, service: Box | undefined): readonly SceneEdge[] =>
  service === undefined ? [] : [plainEdge(curve(rightMiddle(row), leftMiddle(service)))];

const plainEdge = (path: string): SceneEdge => ({ path, classes: [] });

// Down the parent's left margin, then across to the child.
const hanging = (parent: Box, child: Box): string => {
  const x = parent.x + (child.x - parent.x) / 2;
  const end = leftMiddle(child);
  return `M${xy({ x, y: parent.y + parent.height })} L${xy({ x, y: end.y })} L${xy(end)}`;
};

// A line where the redirecting entrypoint's box meets its target's, named;
// when other boxes lie between, round them in a gutter left of the column.
const redirectInset = 24;
const redirectLabelOffset: Point = { x: 8, y: 4 };
// Distances left of the entrypoint column: the line, the middle of its
// upright label, and the gutter's whole width.
const gutter = { line: 12, label: 22, width: 30 } as const;

type Redirect = { readonly from: Box; readonly to: Box; readonly around: boolean };

const redirectsOf = (graph: GraphJSON, placedEntryPoints: readonly Placed[]): readonly Redirect[] => {
  const entryPoints = new Map(placedEntryPoints.map((item) => [item.id, item.box]));
  const boxes = [...entryPoints.values()];
  return graph.nodes.flatMap((node) => {
    const [from, to] = [entryPoints.get(node.id), entryPoints.get(`entrypoint:${node.redirectTo ?? ""}`)];
    return node.kind !== "entrypoint" || from === undefined || to === undefined
      ? []
      : [{ from, to, around: hasBoxBetween(from, to, boxes) }];
  });
};

const hasBoxBetween = (from: Box, to: Box, boxes: readonly Box[]): boolean => {
  const [top, bottom] = [Math.min(from.y, to.y), Math.max(from.y, to.y)];
  return boxes.some((box) => box.y > top && box.y < bottom);
};

const redirectEdge = (redirect: Redirect): SceneEdge => (redirect.around ? aroundEdge(redirect) : straightEdge(redirect));

const straightEdge = ({ from, to }: Redirect): SceneEdge => {
  const x = from.x + redirectInset;
  const [start, end] = from.y < to.y ? [from.y + from.height, to.y] : [from.y, to.y + to.height];
  const position = { x: x + redirectLabelOffset.x, y: (start + end) / 2 + redirectLabelOffset.y };
  return { path: `M${xy({ x, y: start })} L${xy({ x, y: end })}`, classes: ["redirect"], label: { position, text: "redirects", classes: [] } };
};

const aroundEdge = ({ from, to }: Redirect): SceneEdge => {
  const [start, end] = [leftMiddle(from), leftMiddle(to)];
  const x = from.x - gutter.line;
  const position = { x: from.x - gutter.label, y: (start.y + end.y) / 2 };
  return {
    path: `M${xy(start)} L${xy({ x, y: start.y })} L${xy({ x, y: end.y })} L${xy(end)}`,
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

const boundsOf = (boxes: readonly Box[]): Box => {
  if (boxes.length === 0) return { x: 0, y: 0, width: 0, height: 0 };
  const left = Math.min(...boxes.map((box) => box.x));
  const top = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  const bottom = Math.max(...boxes.map((box) => box.y + box.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
};
