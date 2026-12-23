// The panel: its tabs and, on a phone, its sheet.
import type { Page } from "./page.ts";
import { heightAfterTap, type SheetHeight, type SheetHeights, settledHeight } from "./sheet.ts";
import { tabAfter } from "./tabs.ts";

// Tabs and panes are the page's own (index.html), never Traefik's.
export const switchTabsOnClickOrKey = (page: Page): void => {
  page.tabs.addEventListener("click", (event) => {
    const chosen = event.target instanceof Element ? event.target.closest("[role=tab]") : null;
    if (chosen === null) return;
    selectTab(page, chosen);
  });
  page.tabs.addEventListener("keydown", (event) => {
    const next = tabMovedTo([...page.tabs.querySelectorAll<HTMLElement>("[role=tab]")], event);
    if (next === undefined) return;
    event.preventDefault(); // Home and End would scroll the page
    selectTab(page, next);
    next.focus();
  });
};

const tabMovedTo = (tabs: readonly HTMLElement[], event: KeyboardEvent): HTMLElement | undefined => {
  const index = tabAfter(tabs.length, tabs.findIndex((tab) => tab === event.target), event.key);
  return index === undefined ? undefined : tabs[index];
};

// Where a drag of the sheet's handle started; replaced, never changed in place.
type Drag = {
  readonly startY: number;
  readonly startHeight: number;
  readonly heights: SheetHeights;
  readonly moved: boolean;
};

// The press on the handle under way, if any, and whether the last one was a drag.
type Gesture = {
  readonly drag: Drag | undefined;
  readonly wasDrag: boolean;
};

type GestureRef = { current: Gesture };

// The sheet's handle: a tap opens or closes the sheet, a drag resizes it.
export const resizeSheetOnTapOrDrag = (page: Page): void => {
  const gesture: GestureRef = { current: { drag: undefined, wasDrag: false } };
  dragSheetOnPointer(page, gesture);
  page.sheetHandle.addEventListener("click", (event) => {
    if (isClickEndingDrag(event, gesture.current)) return;
    showSheet(page, heightAfterTap(sheetHeightOf(page)));
  });
};

const dragSheetOnPointer = (page: Page, gesture: GestureRef): void => {
  const handle = page.sheetHandle;
  handle.addEventListener("pointerdown", (event) => {
    handle.setPointerCapture(event.pointerId);
    gesture.current = { drag: dragFrom(page, event.clientY), wasDrag: false };
  });
  handle.addEventListener("pointermove", (event) => {
    const { drag } = gesture.current;
    gesture.current = { ...gesture.current, drag: drag === undefined ? undefined : followPointer(page, drag, event.clientY) };
  });
  const release = (): void => {
    gesture.current = endDrag(page, gesture.current.drag);
  };
  handle.addEventListener("pointerup", release);
  handle.addEventListener("pointercancel", release);
};

const endDrag = (page: Page, drag: Drag | undefined): Gesture => {
  if (drag?.moved !== true) return { drag: undefined, wasDrag: false };
  settle(page, drag);
  return { drag: undefined, wasDrag: true };
};

const dragFrom = (page: Page, startY: number): Drag => ({
  startY,
  startHeight: page.panel.getBoundingClientRect().height,
  heights: measuredHeights(page),
  moved: false,
});

// The heights the sheet can settle at, as laid out now.
const measuredHeights = (page: Page): SheetHeights => ({
  hidden: page.sheetHandle.getBoundingClientRect().bottom - page.panel.getBoundingClientRect().top,
  default: window.innerHeight * defaultSheetShare,
  full: page.panel.parentElement?.clientHeight ?? window.innerHeight,
});

// The share of the screen the style sheet gives the sheet by default (42vh).
const defaultSheetShare = 0.42;

// Moves of a few pixels are part of a tap, not a drag.
const dragThreshold = 8;

const followPointer = (page: Page, drag: Drag, y: number): Drag => {
  if (!drag.moved && Math.abs(y - drag.startY) < dragThreshold) return drag;
  showDragged(page, draggedHeight(drag, y));
  return { ...drag, moved: true };
};

const draggedHeight = ({ startY, startHeight, heights }: Drag, y: number): number =>
  Math.min(Math.max(startHeight + startY - y, heights.hidden), heights.full);

const showDragged = (page: Page, height: number): void => {
  page.panel.toggleAttribute("data-dragging", true);
  page.panel.style.setProperty("--sheet-dragged", `${String(height)}px`);
};

const settle = (page: Page, drag: Drag): void => {
  const settled = settledHeight(drag.heights, page.panel.getBoundingClientRect().height);
  page.panel.toggleAttribute("data-dragging", false);
  showSheet(page, settled);
};

// A pointer's click after a drag ends the drag; a key's click (detail 0) is always a tap.
const isClickEndingDrag = (event: MouseEvent, { wasDrag }: Gesture): boolean => event.detail > 0 && wasDrag;

// The style sheet sizes the sheet by its data-sheet.
const showSheet = (page: Page, height: SheetHeight): void => {
  page.panel.setAttribute("data-sheet", height);
  page.sheetHandle.setAttribute("aria-expanded", String(height === "full"));
};

const sheetHeightOf = (page: Page): SheetHeight => {
  const shown = page.panel.getAttribute("data-sheet");
  return shown === "hidden" || shown === "full" ? shown : "default";
};

// One tab selected and reachable with Tab, its pane the only one shown.
export const selectTab = (page: Page, chosen: Element): void => {
  page.tabs.querySelectorAll("[role=tab]").forEach((tab) => {
    const isChosen = tab === chosen;
    tab.setAttribute("aria-selected", String(isChosen));
    tab.setAttribute("tabindex", isChosen ? "0" : "-1");
    const pane = page.tabs.ownerDocument.getElementById(tab.getAttribute("aria-controls") ?? "");
    pane?.toggleAttribute("hidden", !isChosen);
  });
};

export const isSelected = (tab: Element): boolean => tab.getAttribute("aria-selected") === "true";
