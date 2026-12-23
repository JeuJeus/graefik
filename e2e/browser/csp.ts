import type { Page } from "@playwright/test";

// The page's Content Security Policy violations so far, as the browser
// reported them in the console.
export const cspViolationsOf = async (page: Page): Promise<readonly string[]> =>
  (await page.consoleMessages()).map((message) => message.text()).filter((text) => text.includes("Content Security Policy"));
