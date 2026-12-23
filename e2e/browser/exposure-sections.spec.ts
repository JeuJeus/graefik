import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./coverage.ts";
import { hostCard, openWith, row, search, sectionBar } from "./app.ts";
import { openSheet } from "./open.ts";
import { manyHosts, withWarning } from "./graphs.ts";

test("the Exposure pane's bar counts the hosts and findings it lists, as the filter changes them", async ({ page }) => {
  await openWith(page, withWarning);

  await expect(sectionBar(page).getByRole("button")).toHaveText(["Hosts 2", "Findings 1"]);
  await search(page).fill("other");
  await expect(sectionBar(page).getByRole("button")).toHaveText(["Hosts 1", "Findings 1"]);
  await search(page).fill("nothing matches");
  await expect(sectionBar(page).getByRole("button")).toHaveText(["Hosts 0", "Findings 1"]);
});

// Enough hosts that the findings are far below them.
const manyHostsWithFinding = { ...manyHosts, findings: withWarning.findings };

[{ width: 1280, height: 720 }, { width: 390, height: 740 }].forEach((viewport) => {
  test(`at ${String(viewport.width)}px the section bar stays in view while the pane scrolls`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openWith(page, manyHostsWithFinding);
    await openSheet(page);

    await page.locator("#findings li").scrollIntoViewIfNeeded();

    await expect(sectionBar(page)).toBeInViewport({ ratio: 1 });
  });
});

const sectionButton = (page: Page, name: "Hosts" | "Findings"): Locator => sectionBar(page).getByRole("button", { name: new RegExp(`^${name}`) });

const heading = (page: Page, name: string): Locator => page.locator("#pane-exposure").getByRole("heading", { name });

// How far below the bar the element starts; negative when the bar covers it.
const gapBelowBar = async (page: Page, element: Locator): Promise<number> =>
  ((await element.boundingBox())?.y ?? Number.NaN) - (await sectionBar(page).evaluate((bar) => bar.getBoundingClientRect().bottom));

[{ width: 1280, height: 720 }, { width: 390, height: 740 }].forEach((viewport) => {
  test(`at ${String(viewport.width)}px the section bar jumps to a section by keyboard`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openWith(page, manyHostsWithFinding);
    await openSheet(page);

    await sectionButton(page, "Findings").press("Enter");

    await expect(page.locator("#findings li")).toBeInViewport({ ratio: 1 });

    await sectionButton(page, "Hosts").press("Enter");

    await expect(heading(page, "Hosts, worst first")).toBeInViewport({ ratio: 1 });
    expect(await gapBelowBar(page, heading(page, "Hosts, worst first")), "not under the bar").toBeGreaterThanOrEqual(0);
  });
});

// The names of the bar's buttons that assistive technology hears as current.
const currentOf = (page: Page): Promise<readonly string[]> => sectionBar(page).locator("[aria-current=true]").allInnerTexts();

[{ width: 1280, height: 720 }, { width: 390, height: 740 }].forEach((viewport) => {
  test(`at ${String(viewport.width)}px the section bar marks the section scrolled to`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openWith(page, manyHostsWithFinding);
    await openSheet(page);
    await expect.poll(() => currentOf(page)).toEqual(["Hosts 32"]);

    await page.locator("#findings li").scrollIntoViewIfNeeded();
    await expect.poll(() => currentOf(page)).toEqual(["Findings 1"]);

    await hostCard(page, "z1.example").scrollIntoViewIfNeeded();
    await expect.poll(() => currentOf(page)).toEqual(["Hosts 32"]);
  });
});

// Nothing to scroll once the filter leaves a host or two: the hosts are current again.
test("the section bar marks the hosts again when filtering leaves nothing to scroll", async ({ page }) => {
  await openWith(page, manyHostsWithFinding);
  await sectionButton(page, "Findings").click();
  await expect.poll(() => currentOf(page)).toEqual(["Findings 1"]);

  await search(page).fill("z29");

  await expect.poll(() => currentOf(page)).toEqual(["Hosts 1"]);
});

[{ width: 1280, height: 720 }, { width: 390, height: 740 }].forEach((viewport) => {
  test(`at ${String(viewport.width)}px a host selected in the graph from further down is not left under the section bar`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openWith(page, manyHostsWithFinding);
    await openSheet(page);
    await page.locator("#findings li").scrollIntoViewIfNeeded();
    await row(page, "z1").click();

    await expect(row(page, "z1")).toHaveClass(/\blit\b/);
    await expect.poll(() => gapBelowBar(page, hostCard(page, "z1.example"))).toBeGreaterThanOrEqual(0);
  });
});

// A smaller window ends the pane further down, with no scroll to say so.
test("the section bar marks the hosts when a smaller window moves the end away", async ({ page }) => {
  await openWith(page, manyHostsWithFinding);
  await sectionButton(page, "Findings").click();
  await expect.poll(() => currentOf(page)).toEqual(["Findings 1"]);

  await page.setViewportSize({ width: 1280, height: 400 });

  await expect.poll(() => currentOf(page)).toEqual(["Hosts 32"]);
});
