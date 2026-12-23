// The panel: its tabs and, on a phone, its sheet.
import type { Page } from "./page.ts";
import { type Drag, dragTo, heightAfterTap, type SheetHeight, type SheetHeights, settledHeight, toSheetHeight } from "./sheet.ts";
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

// The drag under way on the sheet's handle, and whether the click the browser sends after it is still to come.
type Press = {
  readonly drag: Drag | undefined;
  readonly clickEndsDrag: boolean;
};

type PressRef = { current: Press };

const noPress: Press = { drag: undefined, clickEndsDrag: false };

// The sheet's handle: a tap steps the sheet to its next height and then calls
// `afterTap` (the graph has a new room); a drag resizes it and calls nothing.
export const resizeSheetOnTapOrDrag = (page: Page, afterTap: () => void): void => {
  const press: PressRef = { current: noPress };
  dragSheetOnPointer(page, press);
  page.sheetHandle.addEventListener("click", (event) => {
    if (press.current.clickEndsDrag && isPointerClick(event)) return;
    showSheet(page, heightAfterTap(toSheetHeight(page.panel.getAttribute("data-sheet"))));
    afterTap();
  });
};

// A release sends a click with a count of presses; Enter or Space sends one with none.
const isPointerClick = (event: MouseEvent): boolean => event.detail > 0;

// Moves count while the handle holds the pointer: the browser lets go of it on pointerup and pointercancel,
// and may take it away before either (seen once in CI); whichever comes first ends the drag.
const dragSheetOnPointer = (page: Page, press: PressRef): void => {
  const handle = page.sheetHandle;
  handle.addEventListener("pointerdown", (event) => {
    if (!isMainPress(event)) return;
    handle.setPointerCapture(event.pointerId);
    press.current = { drag: dragFrom(page, event.clientY), clickEndsDrag: false };
  });
  handle.addEventListener("pointermove", (event) => {
    const { drag } = press.current;
    if (drag === undefined || !handle.hasPointerCapture(event.pointerId)) return;
    press.current = { ...press.current, drag: dragTo(drag, event.clientY) };
    showDragged(page, press.current.drag?.draggedTo);
  });
  endDragOnRelease(page, press);
};

const endDragOnRelease = (page: Page, press: PressRef): void => {
  const handle = page.sheetHandle;
  const release = (event: PointerEvent): void => {
    if (!handle.hasPointerCapture(event.pointerId)) return; // another finger's
    endPress(page, press);
  };
  handle.addEventListener("pointerup", release);
  handle.addEventListener("pointercancel", release);
  handle.addEventListener("lostpointercapture", () => {
    endPress(page, press);
  });
};

// The first finger, the pen's tip or the main mouse button: a second finger or another button drags nothing.
const isMainPress = (event: PointerEvent): boolean => event.isPrimary && event.button === 0;

// The click that follows a drag comes in the same turn as its pointerup, before any timer runs.
const endPress = (page: Page, press: PressRef): void => {
  if (press.current.drag === undefined) return; // already ended
  const wasDrag = settle(page, press.current.drag);
  press.current = { drag: undefined, clickEndsDrag: wasDrag };
  setTimeout(() => {
    press.current = { ...press.current, clickEndsDrag: false };
  });
};

const dragFrom = (page: Page, startY: number): Drag => ({
  startY,
  startHeight: page.panel.getBoundingClientRect().height,
  heights: measuredHeights(page),
  draggedTo: undefined,
});

// The heights the sheet can settle at, as laid out now; the style sheet sets the default one.
const measuredHeights = (page: Page): SheetHeights => ({
  hidden: page.sheetHandle.getBoundingClientRect().bottom - page.panel.getBoundingClientRect().top,
  default: parseFloat(getComputedStyle(page.panel).getPropertyValue("--sheet-default")),
  full: page.panel.parentElement?.clientHeight ?? window.innerHeight,
});

const showDragged = (page: Page, height: number | undefined): void => {
  if (height === undefined) return;
  page.panel.toggleAttribute("data-dragging", true);
  page.panel.style.setProperty("--sheet-dragged", `${String(height)}px`);
};

// Whether the press was a drag, which the sheet then settles from.
const settle = (page: Page, drag: Drag | undefined): boolean => {
  if (drag?.draggedTo === undefined) return false;
  page.panel.toggleAttribute("data-dragging", false);
  showSheet(page, settledHeight(drag.heights, drag.draggedTo));
  return true;
};

// The style sheet sizes the sheet by its data-sheet; expanded means its tabs and panes show.
const showSheet = (page: Page, height: SheetHeight): void => {
  page.panel.setAttribute("data-sheet", height);
  page.sheetHandle.setAttribute("aria-expanded", String(height !== "hidden"));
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
