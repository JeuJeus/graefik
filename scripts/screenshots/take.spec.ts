// Takes the screenshots of shots.ts against the running demo (scripts/screenshots.sh
// starts it and passes its URL). Not a test of the UI: it writes the images.
import { type Page, test } from "@playwright/test";

import { openSheet, openThemed } from "../../e2e/browser/open.ts";
import { type Shot, shots } from "./shots.ts";

const outputDirectory = process.env.GRAEFIK_SCREENSHOT_DIR ?? "";

const openShot = async (page: Page, shot: Shot): Promise<void> => {
  await openThemed(page, shot.theme);
  await openSheet(page);
  await page.locator(`#tab-${shot.tab}`).click();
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
