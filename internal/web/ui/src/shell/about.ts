// The About dialog: what Graefik is, its version, notices and links; a button in the footer and the sheet opens it.
import { modalOnClick } from "./dom.ts";
import type { Page } from "./page.ts";

export const aboutOnClick = (page: Page): void => {
  modalOnClick(page.about, page.aboutButtons, page.aboutClose);
};

// The browser demo has no server to ask for a version; it is deployed from the
// latest source, and its module carries TinyGo's runtime.
export const showBrowserDemo = (page: Page): void => {
  page.aboutVersion.textContent = "browser demo, built from the latest source";
  page.tinyGoNotice.hidden = false;
};
