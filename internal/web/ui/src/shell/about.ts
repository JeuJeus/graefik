// The About dialog: what Graefik is, its version, notices and links; a button in the footer and the sheet opens it.
import { closeOnOutsideClick } from "./dom.ts";
import type { Page } from "./page.ts";

export const aboutOnClick = (page: Page): void => {
  page.aboutButtons.forEach((button) => {
    button.addEventListener("click", () => {
      page.about.showModal();
    });
  });
  page.aboutClose.addEventListener("click", () => {
    page.about.close();
  });
  closeOnOutsideClick(page.about);
};
