// The comparisons are worth nothing if they let small changes pass: each of
// these must make the exposure view differ from its baseline.
import { expect, test } from "@playwright/test";

import { openPage } from "./page.ts";
import { looks } from "./views.ts";

const smallChanges = [
  { change: "one pixel more padding on the host cards", css: ".host-card { padding-left: 11px !important; }" },
  { change: "a border one pixel wider", css: "header { border-bottom-width: 2px !important; }" },
  { change: "a corner one pixel rounder", css: "#refresh { border-radius: 7px !important; }" },
  { change: "a slightly fainter text", css: "#status { opacity: 0.95 !important; }" },
];

const changedLooks = looks.flatMap((look) => smallChanges.map((smallChange) => ({ ...look, ...smallChange })));

changedLooks.forEach(({ name, use, change, css }) => {
  test.describe(`${name}, ${change}`, () => {
    test.use(use);

    test("is noticed", async ({ page }) => {
      await openPage(page);
      await page.addStyleTag({ content: css });

      await expect(page.locator("body")).not.toHaveScreenshot(`${name}-exposure.png`);
    });
  });
});
