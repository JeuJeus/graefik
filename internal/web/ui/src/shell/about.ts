// The About dialog: what Graefik is, its version, notices and links; a button in the footer and the sheet opens it.
import { modalOnClick } from "./dom.ts";
import type { Page } from "./page.ts";

export const aboutOnClick = (page: Page): void => {
  modalOnClick(page.about, page.aboutButtons, page.aboutClose);
};
