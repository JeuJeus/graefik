import { expect, test } from "@playwright/test";

test("loads and draws the routing graph", async ({ page }) => {
  await page.goto("/");

  await expect(page.locator("#status")).toHaveText(/^Loaded \d+ nodes, \d+ edges$/);
  await expect(page.locator("#graph canvas").first()).toBeVisible();
});
