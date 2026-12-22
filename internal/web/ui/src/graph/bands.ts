// Pure: the bands behind the router rows that say which zone each run of rows
// belongs to, now that the order of the entrypoints no longer keeps zones together.
import type { NodeJSON, ZoneJSON } from "../model/graph.ts";
import type { Lookups } from "../model/model.ts";
import type { Row } from "../model/rows.ts";
import type { PlacedRow } from "./columns.ts";
import type { Part } from "./scene.ts";
import type { Box } from "./viewport.ts";

/** A zone's run of rows: its box, its zone's class and what to draw in it. */
export type Band = { readonly box: Box; readonly classes: readonly string[]; readonly parts: readonly Part[] };

const marginTop = 2;
const marginRight = 6;
const cornerRadius = 4;
// Text isn't measured in the pure core: a generous estimate per character, in px.
const labelCharacterWidth = 6;
const labelPadding = 8;
// The first row's line arrives below this baseline, so nothing crosses the label.
const labelBaseline = 10;
// Short, so the margin they need stays small; the entrypoint's own box says "Unknown reach".
const zoneLabels: Readonly<Record<string, string>> = { public: "Internet", lan: "LAN", unknown: "Unknown" } satisfies Record<ZoneJSON, string>;
// The same room on the left for every zone's label, sized for the longest, so the bands look alike.
const leftMargin = Math.max(...Object.values(zoneLabels).map((label) => label.length)) * labelCharacterWidth + 2 * labelPadding;

type Run = { readonly zone: string; readonly rows: readonly PlacedRow[] };
// Rows no entrypoint reaches have no zone; they end a run and are in none.
type MaybeRun = { readonly zone: string | undefined; readonly rows: readonly PlacedRow[] };

export const bandsOf = ({ nodes }: Pick<Lookups, "nodes">, placedRows: readonly PlacedRow[]): readonly Band[] =>
  runsOf(nodes, placedRows).map(toBand);

// Rows no entrypoint reaches have none, so no zone.
const zoneOfRow = (nodes: ReadonlyMap<string, NodeJSON>, row: Row): string | undefined => {
  const entryPoint = nodes.get(row.entryPoint ?? "");
  return entryPoint?.kind === "entrypoint" ? knownZone(entryPoint.zone) : undefined;
};

const knownZone = (zone: string | undefined): string => (zone !== undefined && Object.hasOwn(zoneLabels, zone) ? zone : "unknown");

const runsOf = (nodes: ReadonlyMap<string, NodeJSON>, placedRows: readonly PlacedRow[]): readonly Run[] => {
  const zoneOfRows = placedRows.map((placed) => zoneOfRow(nodes, placed.row));
  const starts = zoneOfRows.flatMap((zone, i) => (i === 0 || zone !== zoneOfRows[i - 1] ? [i] : []));
  return starts.map((start, i): MaybeRun => ({ zone: zoneOfRows[start], rows: placedRows.slice(start, starts[i + 1]) })).filter(isZoned);
};

const isZoned = (run: MaybeRun): run is Run => run.zone !== undefined;

const toBand = ({ zone, rows }: Run): Band => {
  const box = boxAround(rows.map((placed) => placed.box));
  return { box, classes: [`zone-${zone}`], parts: [backgroundOf(box), labelOf(zone)] };
};

// Folded, not spread into Math.min: every row as an argument would overflow the stack on very large data.
const boxAround = (boxes: readonly Box[]): Box => {
  const edges = boxes.reduce(
    (soFar, box) => ({
      left: Math.min(soFar.left, box.x),
      top: Math.min(soFar.top, box.y),
      right: Math.max(soFar.right, box.x + box.width),
      bottom: Math.max(soFar.bottom, box.y + box.height),
    }),
    { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity },
  );
  const [left, top] = [edges.left - leftMargin, edges.top - marginTop];
  return { x: left, y: top, width: edges.right + marginRight - left, height: edges.bottom + marginTop - top };
};

const backgroundOf = (box: Box): Part => ({ tag: "rect", attributes: { width: String(box.width), height: String(box.height), rx: String(cornerRadius) } });

const labelOf = (zone: string): Part => ({ tag: "text", attributes: { x: String(labelPadding), y: String(labelBaseline) }, text: zoneLabels[zone] ?? "" });
