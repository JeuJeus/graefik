import type { Locator } from "@playwright/test";
import { expect, test } from "./coverage.ts";
import { hostCard, nodesOf, openWith, refreshGraph, row, search } from "./app.ts";
import { manyHosts, twoHosts, withWarning } from "./graphs.ts";

const opacityOf = (element: Locator): Promise<number> => element.evaluate((node) => Number(getComputedStyle(node).opacity));

test("the search hides the cards of the hosts it doesn't match and fades their rows", async ({ page }) => {
  await openWith(page, twoHosts);

  await search(page).fill("APP");

  await expect(hostCard(page, "app.example")).toBeVisible();
  await expect(hostCard(page, "other.example")).toBeHidden();
  await expect.poll(() => opacityOf(row(page, "other")), "row faded").toBeLessThan(1);
  expect(await opacityOf(row(page, "app")), "row kept").toBe(1);
  expect(await opacityOf(nodesOf(page, "entrypoint")), "entrypoint kept").toBe(1);
});

// An edge into a row the search drops leads nowhere kept: it fades with the row.
test("the search fades the edges into and out of the rows it drops", async ({ page }) => {
  await openWith(page, twoHosts);
  const edges = page.locator("#edges .edge");

  await search(page).fill("app");

  await expect.poll(async () => (await Promise.all((await edges.all()).map(opacityOf))).toSorted(), "other's two edges faded").toEqual([0.45, 0.45, 1, 1]);
});

// A faded row still selects, but its card is hidden: the panel says why instead of showing nothing.
test("selecting a row the search drops says its host is hidden, until the search keeps it", async ({ page }) => {
  await openWith(page, twoHosts);
  await search(page).fill("app");
  const note = page.locator("#pane-exposure").getByRole("status");

  await row(page, "other").click();

  await expect(note).toHaveText("Hidden by the search or At-risk hosts only: other.example");
  await search(page).fill("");
  await expect(note).toBeHidden();
});

test("the note on a hidden host comes into view, wherever the panel was scrolled", async ({ page }) => {
  await openWith(page, manyHosts);
  await search(page).fill("z");
  await hostCard(page, "z29.example").scrollIntoViewIfNeeded();
  const note = page.locator("#pane-exposure").getByRole("status");

  await row(page, "other").click();

  await expect(note).toHaveText("Hidden by the search or At-risk hosts only: other.example");
  await expect(note).toBeInViewport();
});

// A refresh draws new rows and cards: the search still typed must still apply.
test("a refresh keeps the search's filtering", async ({ page }) => {
  await openWith(page, twoHosts);
  await search(page).fill("app");

  await refreshGraph(page);

  await expect(hostCard(page, "other.example")).toBeHidden();
  await expect.poll(() => opacityOf(row(page, "other")), "row faded").toBeLessThan(1);
});

test("at-risk hosts only keeps the hosts with an error or a warning, and toggles back", async ({ page }) => {
  await openWith(page, withWarning);
  const toggle = page.getByRole("button", { name: "At-risk hosts only" });

  await toggle.click();

  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(hostCard(page, "app.example")).toBeVisible();
  await expect(hostCard(page, "other.example")).toBeHidden();

  await toggle.click();

  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(hostCard(page, "other.example")).toBeVisible();
});
