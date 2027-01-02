import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./coverage.ts";
import { openWith } from "./app.ts";
import { chain } from "./graphs.ts";
import { openSheet } from "./open.ts";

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

// Nothing of the failure reaches the page: the console has the reason.
test("when the version cannot be read, the dialog still opens and says only that the version is unavailable", async ({ page }) => {
  await page.route("**/api/version", (route) => route.fulfill({ status: 500, body: "internal detail" }));
  await openWith(page, chain);

  await aboutButton(page).click();

  await expect(aboutDialog(page).locator("p").first()).toHaveText("Version: unavailable");
  await expect(aboutDialog(page)).not.toContainText("internal detail");
});

test("the Close button closes the dialog and returns to the About button", async ({ page }) => {
  await openWith(page, chain);
  await aboutButton(page).click();

  await aboutDialog(page).getByRole("button", { name: "Close" }).click();

  await expect(aboutDialog(page)).toBeHidden();
  await expect(aboutButton(page)).toBeFocused();
});

test("on a phone the sheet's About button opens the dialog", async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 800 });
  await openWith(page, chain);
  await openSheet(page);

  await page.locator("#panel").getByRole("button", { name: "About" }).click();

  await expect(aboutDialog(page)).toBeVisible();
});

const aboutLinks = [
  ["GNU AGPL 3.0 or later", "https://github.com/JeuJeus/graefik/blob/main/LICENSE"],
  ["Source code", "https://github.com/JeuJeus/graefik"],
  ["Documentation", "https://graefik.de/"],
  ["Issue tracker", "https://github.com/JeuJeus/graefik/issues"],
] as const;

test("the dialog says what Graefik does, who holds the copyright under which license, and which third-party software it contains", async ({ page }) => {
  await openWith(page, chain);
  await aboutButton(page).click();

  const about = aboutDialog(page);
  await expect(about).toContainText("It only reads Traefik's API and never changes its configuration.");
  await expect(about).toContainText("Copyright © 2026 Julius Figge. Licensed under the GNU AGPL 3.0 or later.");
  await expect(about.getByRole("heading", { level: 3, name: "Third-party software" })).toBeVisible();
  await expect(about.locator("#about-notices li")).toHaveText(["Go standard library BSD-3-Clause", "github.com/samber/lo MIT", "golang.org/x/text BSD-3-Clause"]);
});

test("the license, the source, the documentation and the issue tracker open in a new tab, without handing them the page", async ({ page }) => {
  await openWith(page, chain);
  await aboutButton(page).click();

  const links = aboutDialog(page).getByRole("link");
  await expect(links).toHaveText(aboutLinks.map(([name]) => name));
  await Promise.all(
    aboutLinks.map(async ([name, href]) => {
      const link = links.filter({ hasText: name });
      await expect(link).toHaveAttribute("href", href);
      await expect(link).toHaveAttribute("target", "_blank");
      await expect(link).toHaveAttribute("rel", "noopener noreferrer");
    }),
  );
});
