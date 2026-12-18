// Takes the screenshots of shots.ts against the running demo (scripts/screenshots.sh
// starts it and passes its URL). Not a test of the UI: it writes the images.
import { type Page, expect, test } from "@playwright/test";

import { openApp } from "../../e2e/browser/open.ts";
import { type Shot, shots } from "./shots.ts";

const outputDirectory = process.env.GRAEFIK_SCREENSHOT_DIR ?? "";

const openShot = async (page: Page, shot: Shot): Promise<void> => {
  await page.addInitScript((theme) => {
    localStorage.setItem("graefik-theme", theme);
  }, shot.theme);
  await openApp(page, "/");
  await expect(page.locator("#refresh")).toBeEnabled();
  await page.locator(`#tab-${shot.tab}`).click();
  await (shot.showsHelp ? page.locator("#help").click() : Promise.resolve());
  // Text, the help dialog's too, drawn before the fonts settled would differ pixel by pixel between runs.
  await page.evaluate(() => document.fonts.ready);
};

shots.forEach((shot) => {
  test(shot.fileName, async ({ browser }) => {
    const context = await browser.newContext({ viewport: shot.viewport, deviceScaleFactor: 2, hasTouch: shot.hasTouch, reducedMotion: "reduce" });
    const page = await context.newPage();

    await openShot(page, shot);
    await page.screenshot({ path: `${outputDirectory}/${shot.fileName}`, animations: "disabled" });

    await context.close();
  });
});
