import type { Locator } from "@playwright/test";
import { expect, test } from "./coverage.ts";
import { openWith } from "./app.ts";
import { chain } from "./graphs.ts";
import { boxOf } from "./measure.ts";

// The panel beside the graph has three views; one shows at a time.
test("the panel opens on Exposure and a tab switches to its view", async ({ page }) => {
  await openWith(page, chain);
  const tab = (name: string): Locator => page.getByRole("tab", { name });

  await expect(tab("Exposure")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tabpanel")).toHaveAccessibleName("Exposure");

  await tab("Lanes").click();

  await expect(tab("Lanes")).toHaveAttribute("aria-selected", "true");
  await expect(tab("Exposure")).toHaveAttribute("aria-selected", "false");
  await expect(page.getByRole("tabpanel")).toHaveAccessibleName("Lanes");
});

test("the arrow keys move between the tabs and switch the view", async ({ page }) => {
  await openWith(page, chain);

  await page.getByRole("tab", { name: "Exposure" }).focus();
  await page.keyboard.press("ArrowLeft");

  const trace = page.getByRole("tab", { name: "Trace" });
  await expect(trace).toBeFocused();
  await expect(trace).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tabpanel")).toHaveAccessibleName("Trace");
});

const widthOf = async (locator: Locator): Promise<number> => (await locator.boundingBox())?.width ?? 0;

// The graph keeps about two thirds, the panel the rest, beside it.
test("on a wide screen the graph takes about two thirds, the panel the rest on its right", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 900 });
  await openWith(page, chain);

  const [graph, panel] = [page.locator("#graph"), page.locator("#panel")];
  const share = (await widthOf(graph)) / 1500;
  expect(share, "graph share of the width").toBeGreaterThan(0.6);
  expect(share, "graph share of the width").toBeLessThan(0.7);
  expect((await panel.boundingBox())?.x ?? 0, "panel right of the graph").toBeGreaterThanOrEqual(await widthOf(graph));
});

// On a phone the panel is a bottom sheet under the graph; its handle pulls it up.
test("on a narrow screen the panel is a bottom sheet its handle expands", async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 800 });
  await openWith(page, chain);
  const [panel, handle] = [page.locator("#panel"), page.getByRole("button", { name: "Details" })];

  const sheet = await boxOf(panel);
  expect(sheet.width, "full width").toBe(400);
  expect(sheet.height, "42 % of the height").toBeCloseTo(336, -1);
  expect(sheet.y + sheet.height, "at the bottom").toBeCloseTo(800, 0);
  await expect(handle).toHaveAttribute("aria-expanded", "false");
  expect((await boxOf(handle)).height, "a target of at least 28px").toBeGreaterThanOrEqual(28);

  await handle.click();

  await expect(handle).toHaveAttribute("aria-expanded", "true");
  await expect.poll(async () => (await panel.boundingBox())?.height).toBeGreaterThan(600);
});

test("the expanded sheet leaves the header and its buttons uncovered", async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 800 });
  await openWith(page, chain);

  await page.getByRole("button", { name: "Details" }).click();

  const header = await boxOf(page.locator("header"));
  expect((await boxOf(page.locator("#panel"))).y).toBeGreaterThanOrEqual(header.y + header.height);
  await expect(page.locator("#refresh")).toBeEnabled();
  await page.locator("#refresh").click({ trial: true });
});

test("on a wide screen the panel has no sheet handle", async ({ page }) => {
  await openWith(page, chain);

  await expect(page.getByRole("button", { name: "Details" })).toBeHidden();
});
