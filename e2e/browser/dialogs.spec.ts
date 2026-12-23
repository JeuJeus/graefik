import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./coverage.ts";
import { chipMeanings, drawing, openWith, search } from "./app.ts";
import { chain, twoHosts } from "./graphs.ts";
import { type Box, boxOf } from "./measure.ts";
import { touchScreen } from "./touch.ts";

test("? opens the help with the keys; Escape closes only the help, keys wait while it is open", async ({ page }) => {
  await openWith(page, twoHosts);
  await search(page).fill("app");
  await search(page).blur();
  const help = page.getByRole("dialog", { name: "Keys" });

  await page.keyboard.press("?");

  await expect(help).toBeVisible();
  await expect(help).toContainText("Next host");
  await page.keyboard.press("j");
  await expect(page.locator('#hosts [aria-current="true"]')).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(help).toBeHidden();
  await expect(search(page)).toHaveValue("app");
});

test("the help button opens the help, its Close button closes it", async ({ page }) => {
  await openWith(page, twoHosts);
  const help = page.getByRole("dialog", { name: "Keys" });

  await page.getByRole("button", { name: "Keys" }).click();
  await expect(help).toBeVisible();
  await help.getByRole("button", { name: "Close" }).click();

  await expect(help).toBeHidden();
});

// The boxes look alike at a glance: the legend, opened from the graph's upper left, tells them apart.
const nodesUnder = (page: Page, area: Box): Promise<number> =>
  page.locator("#nodes .node").evaluateAll(
    (nodes, at) =>
      nodes.filter((node) => {
        const box = node.getBoundingClientRect();
        return box.left < at.x + at.width && box.right > at.x && box.top < at.y + at.height && box.bottom > at.y;
      }).length,
    area,
  );

const legendButton = (page: Page): Locator => page.locator("#graph-bar").getByRole("button", { name: "Legend" });

const legendDialog = (page: Page): Locator => page.getByRole("dialog", { name: "Legend" });

test("a Legend button at the graph's upper left opens a dialog with the kinds of boxes, a separator and the chips", async ({ page }) => {
  await openWith(page, chain);

  const [button, graph] = await Promise.all([boxOf(legendButton(page)), boxOf(page.locator("#graph"))]);
  expect(button.x - graph.x, "at the left").toBeLessThan(40);
  expect(button.y - graph.y, "at the top").toBeLessThan(40);
  expect((await boxOf(drawing(page))).y, "the drawing starts at the graph's top: the button floats over it").toBe(graph.y);
  expect(await nodesUnder(page, button), "no box under the button at the first fit").toBe(0);
  await legendButton(page).click();

  const legend = legendDialog(page);
  await expect(legend).toBeVisible();
  await Promise.all(["Entrypoint", "Router with its middleware gates", "Service", "Placeholder: never receives requests"].map((kind) => expect(legend).toContainText(kind)));
  await Promise.all(chipMeanings.map(([chip, meaning]) => expect(legend.locator("li", { hasText: meaning }).getByText(chip, { exact: true })).toBeVisible()));
  await expect(legend.getByRole("separator")).toHaveCount(1);
});

test("the legend's texts start at one position, right-aligned markers before them", async ({ page }) => {
  await openWith(page, chain);
  await page.keyboard.press("l");

  const items = legendDialog(page).locator("li");
  const textStarts = await items.evaluateAll((all) =>
    all.map((item) => {
      const range = document.createRange();
      range.setStart(item.lastChild ?? item, 0);
      range.selectNodeContents(item.lastChild ?? item);
      return Math.round(range.getBoundingClientRect().left);
    }),
  );
  const markerEnds = await items.evaluateAll((all) => all.map((item) => Math.round((item.firstElementChild?.getBoundingClientRect().right ?? 0))));

  expect(new Set(textStarts).size, "one start for all texts").toBe(1);
  expect(new Set(markerEnds).size, "markers end at one edge").toBe(1);
});

test("with a keyboard the header has no Legend button: the graph has it", async ({ page }) => {
  await openWith(page, chain);

  await expect(page.locator("header").getByRole("button", { name: "Legend" })).toBeHidden();
});

test("the legend names its two groups with headings, and the dialog is no narrower than 26rem", async ({ page }) => {
  await openWith(page, chain);
  await page.keyboard.press("l");

  const legend = legendDialog(page);
  await expect(legend.getByRole("heading", { level: 3, name: "Boxes" })).toBeVisible();
  await expect(legend.getByRole("heading", { level: 3, name: "Middleware chips" })).toBeVisible();
  expect((await boxOf(legend)).width).toBeGreaterThanOrEqual(26 * 16);
});

test("l opens the legend; keys wait while it is open, Escape and Close close it", async ({ page }) => {
  await openWith(page, twoHosts);
  await search(page).fill("app");
  await search(page).blur();

  await page.keyboard.press("l");
  await expect(legendDialog(page)).toBeVisible();
  await page.keyboard.press("j");
  await expect(page.locator('#hosts [aria-current="true"]')).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(legendDialog(page)).toBeHidden();
  await expect(search(page)).toHaveValue("app");

  await legendButton(page).click();
  await legendDialog(page).getByRole("button", { name: "Close" }).click();
  await expect(legendDialog(page)).toBeHidden();
});

test("the Keys dialog lists the keys only, with l for the legend", async ({ page }) => {
  await openWith(page, chain);

  await page.keyboard.press("?");

  const help = page.getByRole("dialog", { name: "Keys" });
  await expect(help).toContainText("Legend");
  await expect(help.locator(".chip")).toHaveCount(0);
  await expect(help.getByRole("heading", { name: "Middleware chips" })).toHaveCount(0);
});

const dialogOpeners: readonly (readonly [string, string])[] = [
  ["Keys", "?"],
  ["Legend", "l"],
];

dialogOpeners.forEach(([name, key]) => {
  test(`a click outside the ${name} dialog closes it; a click inside does not`, async ({ page }) => {
    await openWith(page, chain);
    const dialog = page.getByRole("dialog", { name });
    await page.keyboard.press(key);
    await expect(dialog).toBeVisible();

    await dialog.getByRole("heading", { level: 2 }).click();
    await expect(dialog).toBeVisible();
    await page.mouse.click(2, 2);
    await expect(dialog).toBeHidden();
  });

  test(`at 320px the ${name} dialog keeps space of at least 24px to both sides`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await openWith(page, chain);
    await page.keyboard.press(key);

    const box = await boxOf(page.getByRole("dialog", { name }));
    expect(box.x, "left").toBeGreaterThanOrEqual(24);
    expect(320 - (box.x + box.width), "right").toBeGreaterThanOrEqual(24);
  });
});

test("the keys in the Keys dialog have 6px between their rows, as the legend's", async ({ page }) => {
  await openWith(page, chain);
  await page.keyboard.press("?");

  const rows = await page.getByRole("dialog", { name: "Keys" }).locator("dt").evaluateAll((all) => all.map((key) => key.getBoundingClientRect()));
  const gaps = rows.slice(1).map((row, i) => Math.round(row.top - (rows[i]?.bottom ?? 0)));
  expect(Math.min(...gaps)).toBeGreaterThanOrEqual(6);
});

test("the Keys dialog is as wide as the legend and right-aligns its keys before one text column", async ({ page }) => {
  await openWith(page, chain);
  await page.keyboard.press("?");

  const help = page.getByRole("dialog", { name: "Keys" });
  expect((await boxOf(help)).width).toBeGreaterThanOrEqual(26 * 16);
  const keyEnds = await help.locator("dt").evaluateAll((all) => all.map((key) => Math.round(key.getBoundingClientRect().right)));
  expect(new Set(keyEnds).size, "keys end at one edge").toBe(1);
});

test.describe("on a touch screen", () => {
  test.use(touchScreen);

  test("the header has a Legend button instead of Keys, and the graph's own button is gone", async ({ page }) => {
    await openWith(page, chain);

    await expect(page.locator("header #help")).toBeHidden();
    await expect(legendButton(page)).toBeHidden();
    await page.locator("header").getByRole("button", { name: "Legend" }).tap();

    await expect(legendDialog(page)).toBeVisible();
    await expect(legendDialog(page)).toBeInViewport({ ratio: 1 });
  });
});
