// Pure: the heights a phone's details sheet settles at.

/** Hidden shows only the handle; default shares the screen with the graph; full covers the graph. */
export type SheetHeight = "hidden" | "default" | "full";

/** Each height in pixels, measured from the page. */
export type SheetHeights = Readonly<Record<SheetHeight, number>>;

/** The height a sheet let go at `draggedTo` pixels snaps to. */
export const settledHeight = (heights: SheetHeights, draggedTo: number): SheetHeight =>
  sheetHeights.reduce((nearest, height) => (distance(heights[height], draggedTo) < distance(heights[nearest], draggedTo) ? height : nearest));

const sheetHeights: readonly [SheetHeight, ...SheetHeight[]] = ["hidden", "default", "full"];

const distance = (from: number, to: number): number => Math.abs(from - to);

/** The height a tap on the handle takes the sheet to: the next one up, from full back to hidden. */
export const heightAfterTap = (height: SheetHeight): SheetHeight => sheetHeights[(sheetHeights.indexOf(height) + 1) % sheetHeights.length] ?? "hidden";

/** A drag of the handle: where it started and, once it moved, the height it holds the sheet at. */
export type Drag = {
  readonly startY: number;
  readonly startHeight: number;
  readonly heights: SheetHeights;
  readonly draggedTo: number | undefined;
};

// Moves of a few pixels are part of a tap. Vertical only and wider than the
// graph's pan threshold: a finger on a small handle wobbles more than on the graph.
const dragThreshold = 8;

/** The drag once the pointer is at `y`: the sheet follows it between hidden and full, after the first few pixels. */
export const dragTo = (drag: Drag, y: number): Drag =>
  drag.draggedTo === undefined && distance(y, drag.startY) < dragThreshold
    ? drag
    : { ...drag, draggedTo: Math.min(Math.max(drag.startHeight + drag.startY - y, drag.heights.hidden), drag.heights.full) };

/** The height a page attribute names; anything else is the default. */
export const toSheetHeight = (value: string | null): SheetHeight => sheetHeights.find((height) => height === value) ?? "default";
