// What the keyboard shortcuts do.
import { hostAfter, noSelection, selectHosts } from "../graph/selection.ts";
import { applyFilter, light, lightAndFocus } from "./drawing.ts";
import { type Action, actionFor, type Press } from "./keys.ts";
import type { Page } from "./page.ts";
import { isSelected, selectTab } from "./panes.ts";
import type { Ref } from "./state.ts";
import { traceSelectedHost } from "./trace-pane.ts";
import { fitToWindow, keyZoomFactor, zoomAtMiddle } from "./view.ts";

// What each shortcut does; the table and the help are in keys.ts.
type KeyAction = (page: Page, state: Ref) => void;

export const actOnKeys = (page: Page, state: Ref): void => {
  page.drawing.ownerDocument.addEventListener("keydown", (event) => {
    if (isDialogOpen(page)) return; // the dialog has the keys; Escape closes it
    if (event.key === "Escape" && page.nodeHelp.matches(":popover-open")) return; // closes the tooltip only
    const action = actionFor(pressOf(event));
    if (action === undefined) return;
    event.preventDefault(); // "/" would open the browser's quick find
    keyActions[action](page, state);
  });
};

// Any open dialog, so one added later cannot be left out of a list.
const isDialogOpen = (page: Page): boolean => page.drawing.ownerDocument.querySelector("dialog[open]") !== null;

const keyActions: Readonly<Record<Action, KeyAction>> = {
  search: (page) => {
    (isSelected(page.traceTab) ? page.traceURL : page.search).focus();
  },
  clear: (page, state) => {
    clearFilterAndSelection(page, state);
  },
  // Through the buttons: a disabled refresh means a load is running.
  atRisk: (page) => {
    page.atRiskOnly.click();
  },
  reload: (page) => {
    page.refresh.click();
  },
  theme: (page) => {
    page.theme.click();
  },
  exposure: (page) => {
    selectTab(page, page.exposureTab);
  },
  lanes: (page) => {
    selectTab(page, page.lanesTab);
  },
  traceTab: (page) => {
    selectTab(page, page.traceTab);
  },
  help: (page) => {
    page.help.showModal();
  },
  legend: (page) => {
    page.legend.showModal();
  },
  next: (page, state) => {
    stepHost(page, state, 1);
  },
  previous: (page, state) => {
    stepHost(page, state, -1);
  },
  trace: (page, state) => {
    traceSelectedHost(page, state);
  },
  fit: (page, state) => {
    fitToWindow(page, state);
  },
  zoomIn: (page, state) => {
    zoomAtMiddle(page, state, keyZoomFactor);
  },
  zoomOut: (page, state) => {
    zoomAtMiddle(page, state, 1 / keyZoomFactor);
  },
};

// A panel selection: the view follows; the card's name takes the focus, so
// Enter selects it again and Tab goes on to its ways.
const stepHost = (page: Page, state: Ref, step: number): void => {
  const shown = [...state.current.hostCards].filter(([, host]) => state.current.shown.hosts.has(host));
  const host = hostAfter(shown.map(([, name]) => name), state.current.selection.hosts, step);
  const name = shown.find(([, candidate]) => candidate === host)?.[0].querySelector<HTMLElement>("h3 button");
  if (host === undefined || name === undefined || name === null) return;
  selectTab(page, page.exposureTab);
  lightAndFocus(page, state, selectHosts(state.current.model, [host]));
  name.focus();
};

// Escape leaves the field typed into, so the next key is a shortcut again.
const clearFilterAndSelection = (page: Page, state: Ref): void => {
  page.search.value = "";
  leaveField(page.drawing.ownerDocument);
  applyFilter(page, state, { ...state.current.filter, term: "" });
  light(page, state, noSelection);
};

const pressOf = (event: KeyboardEvent): Press => ({
  key: event.key,
  modified: event.ctrlKey || event.altKey || event.metaKey,
  typing: isField(event.target),
});

const leaveField = (document: Document): void => {
  const focused = document.activeElement;
  if (!isField(focused)) return;
  focused.blur();
};

const isField = (target: EventTarget | null): target is HTMLElement =>
  target instanceof HTMLInputElement || target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement;
