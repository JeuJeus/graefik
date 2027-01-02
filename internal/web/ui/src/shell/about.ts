// The About dialog: what Graefik is, its version, copyright and notices; a button in the footer and the sheet opens it.
import { copyrightYears } from "../model/copyright.ts";
import { modalOnClick } from "./dom.ts";
import type { Page } from "./page.ts";

// The year Graefik was first published; the page says it until the script runs.
const firstPublished = 2026;

// The copyright runs to the year on the visitor's clock, so no release has to bump it.
export const bindAbout = (page: Page): void => {
  modalOnClick(page.about, page.aboutButtons, page.aboutClose);
  page.aboutYears.textContent = copyrightYears(firstPublished, new Date().getFullYear());
};

// The browser demo has no server to ask for a version; it is deployed from the
// latest source, and its module carries TinyGo's runtime.
export const showBrowserDemo = (page: Page): void => {
  page.aboutVersion.textContent = "browser demo, built from the latest source";
  page.tinyGoNotice.hidden = false;
};
