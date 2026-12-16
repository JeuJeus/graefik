// Pure: the bands behind the router rows that say which zone each run of rows
// belongs to, now that the order of the entrypoints no longer keeps zones together.
import { zoneName } from "../model/entrypoints.ts";
import type { GraphJSON } from "../model/graph.ts";
import type { PlacedRow } from "./columns.ts";
import type { Part } from "./scene.ts";
import type { Box } from "./viewport.ts";

/** A zone's run of rows: its box, its zone's class, what to draw behind the lines and its label, which is drawn over them. */
export type Band = { readonly box: Box; readonly classes: readonly string[]; readonly parts: readonly Part[]; readonly label: readonly Part[] };

// Room around the rows, with the label's column to the left of them.
const marginTop = 2;
const labelColumn = 44;
const marginRight = 6;
// The label is set in capitals, wider than the other text.
const labelCharacterWidth = 8.5;
const labelMargin = 8;
const knownZones: ReadonlySet<string> = new Set(["public", "lan", "unknown"]);

type Run = { readonly zone: string; readonly rows: readonly PlacedRow[] };

export const bandsOf = (graph: GraphJSON, placedRows: readonly PlacedRow[]): readonly Band[] =>
  runsOf(zoneOfEntryPoints(graph), placedRows).map(toBand);

const zoneOfEntryPoints = (graph: GraphJSON): ReadonlyMap<string, string> =>
  new Map(graph.nodes.filter((node) => node.kind === "entrypoint").map((node) => [node.id, knownZone(node.zone)] as const));

const knownZone = (zone: string | undefined): string => (zone !== undefined && knownZones.has(zone) ? zone : "unknown");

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
    parts: [{ tag: "rect", attributes: { width: String(box.width), height: String(box.height), rx: "4" } }],
    label: labelOf(zone, box),
  };
};

const boxAround = (boxes: readonly Box[]): Box => {
  const left = Math.min(...boxes.map((box) => box.x)) - labelColumn;
  const top = Math.min(...boxes.map((box) => box.y)) - marginTop;
  const [right, bottom] = [Math.max(...boxes.map((box) => box.x + box.width)) + marginRight, Math.max(...boxes.map((box) => box.y + box.height)) + marginTop];
  return { x: left, y: top, width: right - left, height: bottom - top };
};

// Written upwards in the band's left column, from its top: the lines of the
// entrypoint bunch up at the middle of the band; left out where the band is too short.
const labelOf = (zone: string, box: Box): readonly Part[] => {
  const name = zoneName(zone);
  const length = name.length * labelCharacterWidth;
  return length + 2 * labelMargin <= box.height
    ? [{ tag: "text", attributes: { transform: `translate(${String(labelColumn / 2 + 4)} ${String(labelMargin + length)}) rotate(-90)`, class: "sub" }, text: name }]
    : [];
};
