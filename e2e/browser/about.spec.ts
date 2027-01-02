import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./coverage.ts";
import { openWith } from "./app.ts";
import { chain } from "./graphs.ts";
import { boxOf, linesOf } from "./measure.ts";
import { openSheet } from "./open.ts";

const aboutDialog = (page: Page): Locator => page.getByRole("dialog", { name: "About Graefik" });

const aboutButton = (page: Page): Locator => page.getByRole("contentinfo").getByRole("button", { name: "About" });

const openAboutFromFooter = (page: Page): Promise<void> => aboutButton(page).click();

const openAboutFromSheet = async (page: Page): Promise<void> => {
  await openSheet(page);
  await page.locator("#panel").getByRole("button", { name: "About" }).click();
};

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

  await openAboutFromSheet(page);

  await expect(aboutDialog(page)).toBeVisible();
});

test("the dialog says what Graefik does, who holds the copyright under which license, and which third-party software it contains", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2027-06-01T12:00:00Z"));
  await openWith(page, chain);
  await aboutButton(page).click();

  const about = aboutDialog(page);
  await expect(about).toContainText("It only reads Traefik's API and never changes its configuration.");
  await expect(about).toContainText("Copyright © 2026–2027 Julius Figge. Licensed under the GNU AGPL 3.0 or later.");
  await expect(about.getByRole("heading", { level: 3, name: "Third-party software" })).toBeVisible();
  await expect(about.locator("#about-notices li").filter({ visible: true })).toHaveText(["Go standard library BSD-3-Clause", "github.com/samber/lo MIT", "golang.org/x/text BSD-3-Clause"]);
  await expect(about.getByText("TinyGo"), "only the browser demo's module has TinyGo's runtime").toBeHidden();
});

// The years follow the clock of whoever opens the page, so no release has to bump them.
test("the copyright runs to the current year", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2030-03-15T12:00:00Z"));
  await openWith(page, chain);
  await aboutButton(page).click();

  await expect(aboutDialog(page)).toContainText("Copyright © 2026–2030 Julius Figge.");
});

// The footer already links the source and the issue tracker: the dialog links only the license.
test("the dialog's one link is the license, opened in a new tab without handing it the page", async ({ page }) => {
  await openWith(page, chain);
  await aboutButton(page).click();

  const link = aboutDialog(page).getByRole("link");
  await expect(link).toHaveText(["GNU AGPL 3.0 or later"]);
  await expect(link).toHaveAttribute("href", "https://github.com/JeuJeus/graefik/blob/main/LICENSE");
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", "noopener noreferrer");
});

const styleOf = (element: Locator, properties: readonly string[]): Promise<readonly string[]> =>
  element.evaluate((node, names) => names.map((name) => getComputedStyle(node).getPropertyValue(name)), properties);

const dialogLook = ["background-color", "color", "border-top-color", "border-top-width", "border-top-left-radius"] as const;

(["light", "dark"] as const).forEach((colorScheme) => {
  test.describe(`on a ${colorScheme} system`, () => {
    test.use({ colorScheme });

    test("the About dialog has the palette, border and corners of the other dialogs", async ({ page }) => {
      await openWith(page, chain);
      await aboutButton(page).click();

      expect(await styleOf(aboutDialog(page), dialogLook)).toEqual(await styleOf(page.locator("#legend-dialog"), dialogLook));
    });

    // A button because it opens a dialog, not a page; it reads as one of the footer's links.
    test("the footer's About button looks like the footer's links beside it", async ({ page }) => {
      await openWith(page, chain);

      const look = ["color", "font-size", "text-decoration-line", "background-color", "border-top-width", "padding-left"] as const;
      expect(await styleOf(aboutButton(page), look)).toEqual(await styleOf(page.getByRole("contentinfo").getByRole("link", { name: "Report an issue" }), look));
    });
  });
});

// Its lines stay short enough to read on a wide screen, and on a phone it keeps room to both sides.
([[1440, 40 * 16, openAboutFromFooter], [320, 320 - 2 * 16, openAboutFromSheet]] as const).forEach(([width, widest, openAbout]) => {
  test(`at ${String(width)} pixels the About dialog is at most ${String(widest)} wide and centred`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    await openWith(page, chain);
    await openAbout(page);

    const box = await boxOf(aboutDialog(page));
    expect(box.width).toBeLessThanOrEqual(widest);
    expect(box.x + box.width / 2, "centred").toBeCloseTo(width / 2, 0);
  });
});

test("the About dialog's section headings look like the legend's", async ({ page }) => {
  await openWith(page, chain);
  await aboutButton(page).click();

  const look = ["font-size", "font-weight", "color"] as const;
  expect(await styleOf(aboutDialog(page).locator("h3").first(), look)).toEqual(await styleOf(page.locator("#legend-dialog h3").first(), look));
});

test("on the narrowest phone no license name breaks across lines", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await openWith(page, chain);
  await openAboutFromSheet(page);

  const licenses = aboutDialog(page).locator(".notice-license").filter({ visible: true });
  await expect(licenses).toHaveText(["BSD-3-Clause", "MIT", "BSD-3-Clause"]);
  expect(await Promise.all((await licenses.all()).map(linesOf))).toEqual([1, 1, 1]);
});
