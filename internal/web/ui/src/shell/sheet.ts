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

/** The height a tap on the handle opens or closes the sheet to. */
export const heightAfterTap = (height: SheetHeight): SheetHeight => (height === "default" ? "full" : "default");
