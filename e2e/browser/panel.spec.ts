import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./coverage.ts";
import { openWith } from "./app.ts";
import { chain } from "./graphs.ts";
import { boxOf } from "./measure.ts";
import { touchScreen } from "./touch.ts";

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

const onPhone = async (page: Page): Promise<void> => {
  await page.setViewportSize({ width: 400, height: 800 });
  await openWith(page, chain);
};

// Drags the sheet's handle by `distance` pixels: down if positive, up if negative.
const dragHandle = async (page: Page, distance: number): Promise<void> => {
  const handle = await boxOf(page.getByRole("button", { name: "Details" }));
  const [x, y] = [handle.x + handle.width / 2, handle.y + handle.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + distance, { steps: 10 });
  await page.mouse.up();
};

test("dragged down, the sheet collapses to its handle and the graph takes the room it gave up", async ({ page }) => {
  await onPhone(page);
  const [panel, handle] = [page.locator("#panel"), page.getByRole("button", { name: "Details" })];

  await dragHandle(page, 300);

  await expect(page.getByRole("tablist")).toBeHidden();
  await expect(page.getByRole("tabpanel")).toBeHidden();
  await expect(handle).toHaveAttribute("aria-expanded", "false");
  const [sheet, graph, grip] = [await boxOf(panel), await boxOf(page.locator("#graph")), await boxOf(handle)];
  expect(sheet.height, "only the handle").toBeLessThan(grip.height + 8);
  expect(sheet.y + sheet.height, "at the bottom").toBeCloseTo(800, 0);
  expect(graph.y + graph.height, "the graph reaches the handle").toBeCloseTo(sheet.y, 0);
});

const sheetHeightOf = async (page: Page): Promise<number> => (await boxOf(page.locator("#panel"))).height;

test("dragged up from its handle, the hidden sheet opens to its default height, and further up to full", async ({ page }) => {
  await onPhone(page);
  const handle = page.getByRole("button", { name: "Details" });
  await dragHandle(page, 300);

  await dragHandle(page, -300);

  await expect(page.getByRole("tabpanel")).toBeVisible();
  expect(await sheetHeightOf(page), "42 % of the height").toBeCloseTo(336, -1);
  await expect(handle).toHaveAttribute("aria-expanded", "false");

  await dragHandle(page, -300);

  await expect(handle).toHaveAttribute("aria-expanded", "true");
  expect(await sheetHeightOf(page), "over the graph").toBeGreaterThan(600);
});

test("a short drag of the handle leaves the sheet where it was", async ({ page }) => {
  await onPhone(page);

  await dragHandle(page, 40);
  await dragHandle(page, -40);

  await expect(page.getByRole("button", { name: "Details" })).toHaveAttribute("aria-expanded", "false");
  expect(await sheetHeightOf(page), "42 % of the height").toBeCloseTo(336, -1);
});

test("a tap on the handle of the hidden sheet opens it to its default height, the next one to full", async ({ page }) => {
  await onPhone(page);
  const handle = page.getByRole("button", { name: "Details" });
  await dragHandle(page, 300);

  await handle.click();

  await expect(page.getByRole("tabpanel")).toBeVisible();
  expect(await sheetHeightOf(page), "42 % of the height").toBeCloseTo(336, -1);

  await handle.click();

  await expect(handle).toHaveAttribute("aria-expanded", "true");
});

test("scrolling the open tab's content leaves the sheet where it is", async ({ page }) => {
  await onPhone(page);
  const before = await boxOf(page.locator("#panel"));

  await page.locator("#panel .sheet-body").hover();
  await page.mouse.wheel(0, 400);

  await expect.poll(() => page.locator("#panel .sheet-body").evaluate((body) => body.scrollTop)).toBeGreaterThan(0);
  expect(await boxOf(page.locator("#panel"))).toEqual(before);
});

// Swipes a finger down the sheet's handle by `distance` pixels, in ten moves, through Chromium's DevTools protocol.
const swipeHandle = async (page: Page, distance: number): Promise<void> => {
  const handle = await boxOf(page.getByRole("button", { name: "Details" }));
  const [x, y] = [handle.x + handle.width / 2, handle.y + handle.height / 2];
  const session = await page.context().newCDPSession(page);
  const touch = (type: string, at: number): Promise<unknown> =>
    session.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y: at }] });
  const moves = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((step) => y + (step * distance) / 10);

  await touch("touchStart", y);
  await moves.reduce((moved: Promise<unknown>, at) => moved.then(() => touch("touchMove", at)), Promise.resolve());
  await touch("touchEnd", y + distance);
};

// A finger on the handle drags the sheet; the browser must not take it as scrolling or zooming the page.
test.describe("on a touch screen", () => {
  test.use(touchScreen);

  test("a finger dragging the handle down collapses the sheet to its handle", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "touch events are sent through Chromium's DevTools protocol");
    await onPhone(page);

    await swipeHandle(page, 300);

    await expect(page.getByRole("tablist")).toBeHidden();
  });
});

// The browser may cancel a press (a call coming in, the page losing focus): the sheet still settles.
test("a drag the browser cancels settles the sheet where it was dragged to", async ({ page }) => {
  await onPhone(page);
  const handle = page.getByRole("button", { name: "Details" });
  const grip = await boxOf(handle);
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip.x + grip.width / 2, grip.y + 300, { steps: 10 });

  await handle.dispatchEvent("pointercancel");

  await expect(page.getByRole("tablist")).toBeHidden();
  expect(await sheetHeightOf(page), "only the handle").toBeLessThan(grip.height + 8);
});
