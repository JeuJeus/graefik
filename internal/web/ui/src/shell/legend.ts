// The legend of the graph: a dialog its buttons open.
import { modalOnClick } from "./dom.ts";
import type { Page } from "./page.ts";

export const legendOnClick = (page: Page): void => {
  modalOnClick(page.legend, page.legendButtons, page.legendClose);
};
