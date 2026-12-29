// The trace URL field's own list of the URLs the routing knows, as an ARIA
// combobox: typing, Down or a click opens it, focusing alone (the "/" key)
// doesn't; Escape closes it before it leaves the field.
import { type MarkedParts, markedParts, movedActive, narrowed } from "../trace/combobox.ts";
import { urlSuggestions } from "../trace/trace.ts";
import { textElement } from "./dom.ts";
import type { Page } from "./page.ts";
import type { Ref } from "./state.ts";
import { chosenEntryPoint } from "./trace-pane.ts";

export const suggestOnURLField = (page: Page, state: Ref): void => {
  const field = page.traceURL;
  const open = (): void => {
    openSuggestions(page, state);
  };
  field.addEventListener("input", open);
  field.addEventListener("click", () => {
    if (isOpen(page)) return; // a click placing the cursor keeps the list as it is
    open();
  });
  field.addEventListener("keydown", (event) => {
    onKey(page, state, event);
  });
  closeOnLeaving(page);
  chooseOnClick(page);
};

// The list goes when the field loses the focus, the trace runs or another
// entrypoint is chosen, whose URLs differ.
const closeOnLeaving = (page: Page): void => {
  const close = (): void => {
    closeSuggestions(page);
  };
  page.traceURL.addEventListener("blur", close);
  page.traceForm.addEventListener("submit", close);
  page.traceEntryPoint.addEventListener("change", close);
};

// A press on an option keeps the focus in the field, so the list is still there for the click.
const chooseOnClick = (page: Page): void => {
  page.traceSuggestions.addEventListener("pointerdown", (event) => {
    event.preventDefault();
  });
  page.traceSuggestions.addEventListener("click", (event) => {
    const option = event.target instanceof Element ? event.target.closest("[role=option]") : null;
    if (option === null) return;
    choose(page, option);
  });
};

// The routing's URLs on the chosen entrypoint that contain what was typed.
const openSuggestions = (page: Page, state: Ref): void => {
  const typed = page.traceURL.value;
  const urls = narrowed(urlSuggestions(state.current.model, chosenEntryPoint(page, state) ?? ""), typed);
  if (urls.length === 0) {
    closeSuggestions(page);
    return;
  }
  const document = page.traceSuggestions.ownerDocument;
  page.traceSuggestions.replaceChildren(...urls.map((url, index) => optionElement(document, markedParts(url, typed), index)));
  page.traceSuggestionsHeading.textContent = `Known URLs (${String(urls.length)})`;
  page.traceSuggestionsBox.hidden = false;
  page.traceURL.setAttribute("aria-expanded", "true");
  page.traceURL.removeAttribute("aria-activedescendant"); // the options are new
};

export const closeSuggestions = (page: Page): void => {
  page.traceSuggestions.replaceChildren();
  page.traceSuggestionsBox.hidden = true;
  page.traceURL.setAttribute("aria-expanded", "false");
  page.traceURL.removeAttribute("aria-activedescendant");
};

// Ids by position only: Traefik's strings never become one.
const optionId = (index: number): string => `trace-suggestion-${String(index)}`;

// The URL as text, the part matching what was typed in bold.
const optionElement = (document: Document, { before, match, after }: MarkedParts, index: number): HTMLElement => {
  const option = document.createElement("li");
  option.setAttribute("role", "option");
  option.setAttribute("id", optionId(index));
  option.setAttribute("aria-selected", "false");
  option.replaceChildren(before, ...(match === "" ? [] : [textElement(document, "strong", match)]), after);
  return option;
};

const isOpen = (page: Page): boolean => !page.traceSuggestionsBox.hidden;

const onKey = (page: Page, state: Ref, event: KeyboardEvent): void => {
  if (isOpen(page) && event.key === "Escape") {
    event.stopPropagation(); // the page's Escape would leave the field
    closeSuggestions(page);
    return;
  }
  if (event.key === "Enter") {
    chooseActive(page, event);
    return;
  }
  if (isOpen(page) || !isOpeningKey(event.key)) {
    moveActive(page, event);
    return;
  }
  openSuggestions(page, state);
  moveActive(page, event);
};

const isOpeningKey = (key: string): boolean => key === "ArrowDown" || key === "ArrowUp";

const options = (page: Page): readonly Element[] => [...page.traceSuggestions.querySelectorAll("[role=option]")];

const activeIndex = (shown: readonly Element[]): number | undefined => {
  const index = shown.findIndex((option) => option.getAttribute("aria-selected") === "true");
  return index < 0 ? undefined : index;
};

const moveActive = (page: Page, event: KeyboardEvent): void => {
  const shown = options(page);
  const next = movedActive(activeIndex(shown), shown.length, event.key);
  if (next === undefined) return;
  event.preventDefault(); // Up and Down would move the cursor
  shown.forEach((option, index) => {
    option.setAttribute("aria-selected", String(index === next));
  });
  page.traceURL.setAttribute("aria-activedescendant", optionId(next));
  shown[next]?.scrollIntoView({ block: "nearest" });
};

// Enter on an active option fills it in instead of tracing what was typed;
// otherwise the list makes way for the trace, or for the browser's word on an
// invalid URL, which submits nothing.
const chooseActive = (page: Page, event: KeyboardEvent): void => {
  const shown = options(page);
  const active = shown[activeIndex(shown) ?? -1];
  if (active === undefined) {
    closeSuggestions(page);
    return;
  }
  event.preventDefault();
  choose(page, active);
};

const choose = (page: Page, option: Element): void => {
  page.traceURL.value = option.textContent;
  closeSuggestions(page);
};
