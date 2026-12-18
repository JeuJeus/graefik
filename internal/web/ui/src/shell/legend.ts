// The legend of the graph: its middleware chips unfold in place.
import type { Page } from "./page.ts";

export const legendOnClick = (page: Page): void => {
  page.legendToggle.addEventListener("click", () => {
    const expanded = page.legendToggle.getAttribute("aria-expanded") !== "true";
    page.legendToggle.setAttribute("aria-expanded", String(expanded));
    page.legendChips.toggleAttribute("hidden", !expanded);
  });
};
