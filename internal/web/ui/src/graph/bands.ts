// Pure: the bands behind the router rows that say which zone each run of rows
// belongs to, now that the order of the entrypoints no longer keeps zones together.
import type { GraphJSON } from "../model/graph.ts";
import type { PlacedRow } from "./columns.ts";
import type { Part } from "./scene.ts";
import type { Box } from "./viewport.ts";

/** A zone's run of rows: its box, its zone's class and what to draw in it. */
export type Band = { readonly box: Box; readonly classes: readonly string[]; readonly parts: readonly Part[] };

const marginTop = 2;
const marginRight = 6;
// Text isn't measured in the pure core: a generous estimate per character, in px.
const labelCharacterWidth = 6;
const labelPadding = 8;
// The first row's line arrives below this baseline, so nothing crosses the label.
const labelBaseline = 10;
// Short, so the margin they need stays small; the entrypoint's own box says "Unknown reach".
const zoneLabels: Readonly<Record<string, string>> = { public: "Internet", lan: "LAN", unknown: "Unknown" };

type Run = { readonly zone: string; readonly rows: readonly PlacedRow[] };

export const bandsOf = (graph: GraphJSON, placedRows: readonly PlacedRow[]): readonly Band[] =>
  runsOf(zoneOfEntryPoints(graph), placedRows).map(toBand);

const zoneOfEntryPoints = (graph: GraphJSON): ReadonlyMap<string, string> =>
  new Map(graph.nodes.filter((node) => node.kind === "entrypoint").map((node) => [node.id, knownZone(node.zone)] as const));

const knownZone = (zone: string | undefined): string => (zone !== undefined && Object.hasOwn(zoneLabels, zone) ? zone : "unknown");

// Consecutive rows of entrypoints of one zone; rows no entrypoint reaches have no zone.
const runsOf = (zones: ReadonlyMap<string, string>, placedRows: readonly PlacedRow[]): readonly Run[] =>
  placedRows.reduce<readonly Run[]>((runs, placed) => {
    const zone = zones.get(placed.row.entryPoint ?? "");
    const last = runs.at(-1);
    if (zone === undefined) return runs;
    return last?.zone === zone ? [...runs.slice(0, -1), { zone, rows: [...last.rows, placed] }] : [...runs, { zone, rows: [placed] }];
  }, []);

const toBand = ({ zone, rows }: Run): Band => {
  const box = boxAround(rows.map((placed) => placed.box));
  return {
    box,
    classes: [`zone-${zone}`],
    parts: [{ tag: "rect", attributes: { width: String(box.width), height: String(box.height), rx: "4" } }, labelOf(zone)],
  };
};

// The same room on the left for every zone's label, sized for the longest, so the bands look alike.
const leftMargin = Math.max(...Object.values(zoneLabels).map((label) => label.length)) * labelCharacterWidth + 2 * labelPadding;

const boxAround = (boxes: readonly Box[]): Box => {
  const left = Math.min(...boxes.map((box) => box.x)) - leftMargin;
  const top = Math.min(...boxes.map((box) => box.y)) - marginTop;
  const [right, bottom] = [Math.max(...boxes.map((box) => box.x + box.width)) + marginRight, Math.max(...boxes.map((box) => box.y + box.height)) + marginTop];
  return { x: left, y: top, width: right - left, height: bottom - top };
};

const labelOf = (zone: string): Part => ({ tag: "text", attributes: { x: String(labelPadding), y: String(labelBaseline) }, text: zoneLabels[zone] ?? "" });
