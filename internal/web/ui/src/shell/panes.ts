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

// The last press on the sheet's handle; replaced on every press, never changed in place.
type DragRef = { current: Drag | undefined };

// The sheet's handle: a tap opens or closes the sheet, a drag resizes it.
export const resizeSheetOnTapOrDrag = (page: Page): void => {
  const drag: DragRef = { current: undefined };
  dragSheetOnPointer(page, drag);
  page.sheetHandle.addEventListener("click", (event) => {
    if (isClickEndingDrag(event, drag.current)) return;
    showSheet(page, heightAfterTap(toSheetHeight(page.panel.getAttribute("data-sheet"))));
  });
};

// Moves count while the handle holds the pointer: the browser lets go of it on pointerup and pointercancel.
const dragSheetOnPointer = (page: Page, drag: DragRef): void => {
  const handle = page.sheetHandle;
  handle.addEventListener("pointerdown", (event) => {
    handle.setPointerCapture(event.pointerId);
    drag.current = dragFrom(page, event.clientY);
  });
  handle.addEventListener("pointermove", (event) => {
    if (drag.current === undefined || !handle.hasPointerCapture(event.pointerId)) return;
    drag.current = dragTo(drag.current, event.clientY);
    showDragged(page, drag.current.draggedTo);
  });
  ["pointerup", "pointercancel"].forEach((type) => {
    handle.addEventListener(type, () => {
      settle(page, drag.current);
    });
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

const settle = (page: Page, drag: Drag | undefined): void => {
  if (drag?.draggedTo === undefined) return;
  page.panel.toggleAttribute("data-dragging", false);
  showSheet(page, settledHeight(drag.heights, drag.draggedTo));
};

// A pointer's click after a drag ends the drag; a key's click (detail 0) is always a tap.
const isClickEndingDrag = (event: MouseEvent, drag: Drag | undefined): boolean => event.detail > 0 && drag?.draggedTo !== undefined;

// The style sheet sizes the sheet by its data-sheet.
const showSheet = (page: Page, height: SheetHeight): void => {
  page.panel.setAttribute("data-sheet", height);
  page.sheetHandle.setAttribute("aria-expanded", String(height === "full"));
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
