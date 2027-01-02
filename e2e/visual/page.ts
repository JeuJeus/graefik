// The page as the screenshot comparisons open it: the UI's files from disk and
// fixed API answers (the demo routing's), so no server or Traefik is needed and
// a change of either moves no baseline. The clock is fixed too: the About
// dialog's copyright runs to the current year.
import type { Page, Route } from "@playwright/test";
import { expect } from "@playwright/test";

const answers: Readonly<Record<string, string>> = {
  "/": "internal/web/ui/index.html",
  "/api/graph": "e2e/visual/graph.json",
  "/api/trace": "e2e/visual/trace.json",
  "/api/version": "e2e/visual/version.json",
};

const answerFromDisk = (route: Route): Promise<void> => {
  const { pathname } = new URL(route.request().url());
  return route.fulfill({ path: answers[pathname] ?? `internal/web${pathname}` });
};

export const openPage = async (page: Page): Promise<void> => {
  await page.route("**/*", answerFromDisk);
  await page.clock.setFixedTime(new Date("2027-06-01T12:00:00Z"));
  await page.goto("/");
  await expect(page.locator("#refresh")).toBeEnabled();
  await expect(page.locator("#status")).toContainText("findings");
};
