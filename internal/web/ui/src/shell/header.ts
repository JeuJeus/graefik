// The header: search and the at-risk switch, help and theme.
import { closeOnOutsideClick, parentElement, textElement } from "./dom.ts";
import { applyFilter } from "./drawing.ts";
import { keyLabel, shortcuts } from "./keys.ts";
import type { Page } from "./page.ts";
import type { Ref } from "./state.ts";
import { type Theme, themeAfter, themeLabel, themeOf } from "./theme.ts";

export const filterOnInput = (page: Page, state: Ref): void => {
  page.search.addEventListener("input", () => {
    applyFilter(page, state, { ...state.current.filter, term: page.search.value });
  });
  page.atRiskOnly.addEventListener("click", () => {
    const atRiskOnly = !state.current.filter.atRiskOnly;
    page.atRiskOnly.setAttribute("aria-pressed", String(atRiskOnly));
    applyFilter(page, state, { ...state.current.filter, atRiskOnly });
  });
};

// The help lists the keys from the same table they work from.
export const helpOnClick = (page: Page): void => {
  const document = page.helpKeys.ownerDocument;
  page.helpKeys.replaceChildren(
    ...shortcuts.flatMap((shortcut) => [
      parentElement(document, "dt", [textElement(document, "kbd", keyLabel(shortcut.key))]),
      textElement(document, "dd", shortcut.description),
    ]),
  );
  page.helpButton.addEventListener("click", () => {
    page.help.showModal();
  });
  page.helpClose.addEventListener("click", () => {
    page.help.close();
  });
  closeOnOutsideClick(page.help);
};

const currentTheme = (root: HTMLElement): Theme => themeOf(root.getAttribute("data-theme"));

// The theme is the root's data-theme, which the style sheet follows and
// stored-theme.ts sets from storage before the page is drawn.
export const themeOnClick = (page: Page): void => {
  const root = page.theme.ownerDocument.documentElement;
  showTheme(page, currentTheme(root));
  page.theme.addEventListener("click", () => {
    const theme = themeAfter(currentTheme(root));
    showTheme(page, theme);
    keepTheme(theme); // after showing it: storage may be refused
  });
};

// Another page of the same site changed the stored theme (another tab, or the
// website around the demo's frame): follow it, so both show the same.
export const followStoredTheme = (page: Page): void => {
  page.theme.ownerDocument.defaultView?.addEventListener("storage", (event) => {
    if (event.key !== themeStorageKey) return;
    showTheme(page, themeOf(event.newValue));
  });
};

// Refused storage only means the theme lasts this visit.
const keepTheme = (theme: Theme): void => {
  try {
    localStorage.setItem(themeStorageKey, theme);
  } catch {
    return;
  }
};

const themeStorageKey = "graefik-theme"; // as in stored-theme.ts

const showTheme = (page: Page, theme: Theme): void => {
  page.theme.ownerDocument.documentElement.setAttribute("data-theme", theme);
  page.theme.setAttribute("aria-label", themeLabel(theme)); // phones show only the name
  page.theme.setAttribute("title", themeLabel(theme));
  page.themeName.textContent = theme;
};
