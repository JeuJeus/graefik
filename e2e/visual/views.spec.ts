import { expect, test } from "@playwright/test";

import { openPage } from "./page.ts";
import { looks, views } from "./views.ts";

const shots = looks.flatMap(({ name, use }) => views.map(({ view, part, show }) => ({ shot: `${name}-${view}`, use, part, show })));

shots.forEach(({ shot, use, part, show }) => {
  test.describe(shot, () => {
    test.use(use);

    test("looks as its baseline", async ({ page }) => {
      await openPage(page);
      await show(page);

      await expect(page.locator(part)).toHaveScreenshot(`${shot}.png`);
    });
  });
});
