// Takes the crops of markings.ts against the running demo (scripts/screenshots.sh
// starts it). Not a test of the UI: it writes the images docs/markings.md shows.
import { type Page, expect, test } from "@playwright/test";

import { openApp } from "../../e2e/browser/open.ts";
import { type MarkingShot, markingShots } from "./markings.ts";

const outputDirectory = `${process.env.GRAEFIK_SCREENSHOT_DIR ?? ""}/markings`;
const margin = 3;

const openDemo = async (page: Page): Promise<void> => {
  await page.addInitScript(() => {
    localStorage.setItem("graefik-theme", "light");
  });
  await openApp(page, "/");
  await expect(page.locator("#refresh")).toBeEnabled();
  // Text drawn before the fonts settled would differ pixel by pixel between runs.
  await page.evaluate(() => document.fonts.ready);
};

// A box with a little room around it, so its border shows whole.
const shootBox = async (page: Page, name: string, path: string): Promise<void> => {
  const bounds = await page.locator("#nodes").getByRole("button", { name, exact: true }).boundingBox();
  if (bounds === null) throw new Error(`no box named ${name}`);
  const clip = { x: bounds.x - margin, y: bounds.y - margin, width: bounds.width + 2 * margin, height: bounds.height + 2 * margin };
  await page.screenshot({ path, clip, animations: "disabled" });
};

const shootFindings = async (page: Page, path: string): Promise<void> => {
  await page.locator("#tab-exposure").click();
  await page.locator("#findings").screenshot({ path, animations: "disabled" });
};

const shoot = (page: Page, shot: MarkingShot): Promise<void> => {
  const path = `${outputDirectory}/${shot.fileName}`;
  return shot.box === undefined ? shootFindings(page, path) : shootBox(page, shot.box, path);
};

markingShots.forEach((shot) => {
  test(shot.fileName, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 1920, height: 984 }, deviceScaleFactor: 2, reducedMotion: "reduce" });
    const page = await context.newPage();

    await openDemo(page);
    await shoot(page, shot);

    await context.close();
  });
});
