import type { Page } from "@playwright/test";

// The links whose stylesheet the browser did not get, for the binary, the
// WebAssembly page and the demo alike. A sheet that failed to load stays
// empty (Chromium keeps an empty one after a 404), so no rules means not loaded.
export const unloadedStylesheetsOf = (page: Page): Promise<readonly (string | null)[]> =>
  page.locator('link[rel="stylesheet"]').evaluateAll((links) => {
    // Runs in the page, so it cannot use a function from this module.
    const hasNoRules = (link: Element): boolean => ((link as HTMLLinkElement).sheet?.cssRules.length ?? 0) === 0;
    return links.filter(hasNoRules).map((link) => link.getAttribute("href"));
  });
