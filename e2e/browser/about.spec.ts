import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./coverage.ts";
import { openWith } from "./app.ts";
import { chain } from "./graphs.ts";

const aboutDialog = (page: Page): Locator => page.getByRole("dialog", { name: "About Graefik" });

const aboutButton = (page: Page): Locator => page.getByRole("contentinfo").getByRole("button", { name: "About" });

const isFocused = (target: Locator): Promise<boolean> => target.evaluate((element) => element === document.activeElement);

// Tab from the page's start to the target, as a keyboard user gets there; far
// more stops than the page has means it is not in the tab order.
const tabTo = async (page: Page, target: Locator): Promise<void> => {
  const reached = await Array.from({ length: 100 }).reduce<Promise<boolean>>(async (before) => (await before) || tabOnce(page, target), Promise.resolve(false));
  expect(reached, "reached with Tab").toBe(true);
};

const tabOnce = async (page: Page, target: Locator): Promise<boolean> => {
  await page.keyboard.press("Tab");
  return isFocused(target);
};

test("the footer's About button, reached by keyboard, opens a dialog with the version the server reports; Escape closes it and returns to the button", async ({ page }) => {
  await page.route("**/api/version", (route) => route.fulfill({ json: { version: "v1.2.3" } }));
  await openWith(page, chain);

  await tabTo(page, aboutButton(page));
  await page.keyboard.press("Enter");

  const about = aboutDialog(page);
  await expect(about).toBeVisible();
  await expect(about).toContainText("Version: v1.2.3");
  await page.keyboard.press("Escape");
  await expect(about).toBeHidden();
  await expect(aboutButton(page)).toBeFocused();
});
