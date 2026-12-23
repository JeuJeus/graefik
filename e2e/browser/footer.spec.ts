import type { Locator } from "@playwright/test";
import { expect, test } from "./coverage.ts";
import { openWith } from "./app.ts";
import { openSheet } from "./open.ts";
import { chain, manyHosts } from "./graphs.ts";
import { type Box, boxOf } from "./measure.ts";

// A build without a release version, as the app under test is.
const identity = "Graefik dev, not affiliated with Traefik Labs";

const projectLinks = [
  ["Source (AGPL-3.0-or-later)", "https://github.com/JeuJeus/graefik"],
  ["Report an issue", "https://github.com/JeuJeus/graefik/issues/new/choose"],
] as const;

// A link out of the page: a new tab that gets neither the page nor its address.
const expectOpensInNewTab = async (link: Locator, href: string): Promise<void> => {
  await expect(link).toHaveAttribute("href", href);
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", "noopener noreferrer");
};

const expectProjectLinks = async (links: Locator): Promise<void> => {
  await Promise.all(projectLinks.map(([name, href]) => expectOpensInNewTab(links.filter({ hasText: name }), href)));
};

// The page footer and the sheet's copy of it must say the same.
const expectAbout = async (about: Locator): Promise<void> => {
  await expect(about.locator(".identity")).toHaveText(identity);
  await expect(about.getByRole("link")).toHaveText(projectLinks.map(([name]) => name));
  await expectProjectLinks(about.getByRole("link"));
};

// What Graefik is and where to go, said once and quietly, without taking the graph's room.
test("from a tablet up, a footer below the graph and the panel names Graefik on the left, its links on the right, and nothing scrolls the page", async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 700 });
  await openWith(page, chain);

  const footer = page.getByRole("contentinfo");
  await expectAbout(footer);
  const [graph, panel, below] = [await boxOf(page.locator("#graph")), await boxOf(page.locator("#panel")), await boxOf(footer)];
  expect(below.y, "below the graph and the panel").toBeGreaterThanOrEqual(Math.max(graph.y + graph.height, panel.y + panel.height));
  expect(below.y + below.height, "at the bottom of the window").toBeCloseTo(700, 0);
  expect(await page.evaluate(() => document.documentElement.scrollHeight), "no page scroll").toBe(700);
  const [named, links] = [await boxOf(footer.locator(".identity")), await boxOf(footer.locator(".project-links"))];
  expect(named.x, "name on the left").toBeCloseTo(20, 0);
  expect(links.x + links.width, "links on the right").toBeCloseTo(980, 0);
  expect(links.y, "on one line").toBeCloseTo(named.y, 0);
});

test("the footer's links open the source and a new issue in a new tab, without handing them the page", async ({ page }) => {
  await openWith(page, chain);

  await expectProjectLinks(page.getByRole("contentinfo").getByRole("link"));
});

test("a release version links to its release notes", async ({ page }) => {
  await page.route("**/api/version", (route) => route.fulfill({ json: { version: "v1.2.3" } }));
  await openWith(page, chain);

  const footer = page.getByRole("contentinfo");
  await expect(footer.locator(".identity")).toHaveText("Graefik v1.2.3, not affiliated with Traefik Labs");
  await expectOpensInNewTab(footer.getByRole("link", { name: "v1.2.3" }), "https://github.com/JeuJeus/graefik/releases/tag/v1.2.3");
});

// How far the text after the product's name starts from the name's end.
const gapBeforeCommaOf = (line: Locator): Promise<number> =>
  line.locator(".product").evaluate((product) => {
    const comma = document.createRange();
    const after = product.nextSibling ?? product;
    comma.setStart(after, 0);
    comma.setEnd(after, 1);
    return comma.getBoundingClientRect().left - product.getBoundingClientRect().right;
  });

([["footer", "footer", 1000], ["phone's sheet", "#panel", 400]] as const).forEach(([place, within, width]) => {
  test(`in the ${place} the comma follows the version directly`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await openWith(page, chain);

    expect(await gapBeforeCommaOf(page.locator(`${within} .identity`))).toBeCloseTo(0, 0);
  });
});

// On a phone a footer would take the graph's room: the same lines close the sheet instead, scrolling with it.
(["Exposure", "Lanes", "Trace"] as const).forEach((tab) => {
  test(`on a phone the footer's lines end the sheet's ${tab} content, and no footer sits below the page`, async ({ page }) => {
    await page.setViewportSize({ width: 400, height: 800 });
    await openWith(page, manyHosts);
    await openSheet(page);
    await page.getByRole("tab", { name: tab }).click();

    const sheetAbout = page.locator("#panel .about");
    await expectAbout(sheetAbout);
    const content = await boxOf(page.getByRole("tabpanel"));
    expect((await boxOf(sheetAbout)).y, "after the tab's content").toBeGreaterThanOrEqual(content.y + content.height);
    await sheetAbout.scrollIntoViewIfNeeded();
    await expect(sheetAbout).toBeInViewport();
    await expect(page.getByRole("contentinfo")).toBeHidden();
  });
});

test("on a phone the footer's lines come into view only at the end of a long tab", async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 800 });
  await openWith(page, manyHosts);
  await openSheet(page);

  const sheetAbout = page.locator("#panel .about");
  await expectAbout(sheetAbout);
  await expect(sheetAbout).not.toBeInViewport();
});

// Where a line's text is, not its box: a block spans the width whatever its alignment.
const textBoxOf = (line: Locator): Promise<Box> =>
  line.evaluate((node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    const { x, y, width, height } = range.getBoundingClientRect();
    return { x, y, width, height };
  });

test("on a phone the sheet's two footer lines are centred, with room between them", async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 800 });
  await openWith(page, chain);
  await openSheet(page);

  const sheetAbout = page.locator("#panel .about");
  await sheetAbout.scrollIntoViewIfNeeded();
  const [named, links] = [await textBoxOf(sheetAbout.locator(".identity")), await textBoxOf(sheetAbout.locator(".project-links"))];
  expect(named.x + named.width / 2, "name centred").toBeCloseTo(200, 0);
  expect(links.x + links.width / 2, "links centred").toBeCloseTo(200, 0);
  expect(links.y - (named.y + named.height), "room between the lines").toBeGreaterThanOrEqual(6);
});
