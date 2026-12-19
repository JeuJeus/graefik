// The legend of the graph: a dialog its button opens.
import type { Page } from "./page.ts";

export const legendOnClick = (page: Page): void => {
  page.legendButtons.forEach((button) => {
    button.addEventListener("click", () => {
      page.legend.showModal();
    });
  });
  page.legendClose.addEventListener("click", () => {
    page.legend.close();
  });
};
