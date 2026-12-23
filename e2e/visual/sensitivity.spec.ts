// The comparisons are worth nothing if they let small changes pass: each of
// these must make a view that shows the changed element differ from its
// baseline. On a phone the host cards are in the sheet, which the exposure
// view leaves closed: the selected view opens it.
import { type Page, expect, test } from "@playwright/test";

import { openPage } from "./page.ts";
import { looks, views } from "./views.ts";

const smallChanges = [
  { change: "one pixel more padding on the host cards", css: ".host-card { padding-left: 11px !important; }", view: "selected" },
  { change: "a border one pixel wider", css: "header { border-bottom-width: 2px !important; }", view: "exposure" },
  { change: "a corner one pixel rounder", css: "#refresh { border-radius: 7px !important; }", view: "exposure" },
  { change: "a slightly fainter text", css: "#status { opacity: 0.95 !important; }", view: "exposure" },
];

const changedLooks = looks.flatMap((look) => smallChanges.map((smallChange) => ({ ...look, ...smallChange })));

const showView = async (page: Page, name: string): Promise<void> => {
  await (views.find(({ view }) => view === name)?.show(page) ?? Promise.reject(new Error(`no view ${name}`)));
};

changedLooks.forEach(({ name, use, change, css, view }) => {
  test.describe(`${name}, ${change}`, () => {
    test.use(use);

    test("is noticed", async ({ page }) => {
      await openPage(page);
      await page.addStyleTag({ content: css });
      await showView(page, view);

      await expect(page.locator("body")).not.toHaveScreenshot(`${name}-${view}.png`);
    });
  });
});
