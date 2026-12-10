// The panel: its tabs and, on a phone, its sheet.
import type { Page } from "./page.ts";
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

export const expandSheetOnClick = (page: Page): void => {
  page.sheetHandle.addEventListener("click", () => {
    toggleExpanded(page.sheetHandle); // the style sheet sizes the sheet by it
  });
};

const toggleExpanded = (button: HTMLElement): void => {
  button.setAttribute("aria-expanded", String(button.getAttribute("aria-expanded") !== "true"));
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
