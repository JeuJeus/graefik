import type { Locator } from "@playwright/test";
import type { FindingJSON, GraphJSON } from "../../internal/web/ui/src/model/graph.ts";
import { expect, test } from "./coverage.ts";
import { dangerOf, expectSelected, hostCard, openLoaded, openWith, sectionBar } from "./app.ts";
import { publicWithoutLogin, twoHosts, withWarning } from "./graphs.ts";

const withFinding = {
  ...twoHosts,
  findings: [{ level: "note", node: "router:other", title: "Public without login" }],
} satisfies GraphJSON;

test("a finding selects its node in the graph", async ({ page }) => {
  await openWith(page, withFinding);

  await page.locator("#findings .finding").getByRole("button").click();

  await expectSelected(page, "other", "app");
});

// Both hosts serve the Internet without a login: one kind of finding, twice.
const withTwoOfAKind = {
  ...twoHosts,
  findings: ["app", "other"].map((name): FindingJSON => ({ level: "note", node: `router:${name}`, title: "Public router without login", detail: "public entrypoints: web" })),
} satisfies GraphJSON;

test("findings of one kind are one line with their count, opening to a button per node", async ({ page }) => {
  await openWith(page, withTwoOfAKind);
  const group = page.locator("#findings .finding");

  await expect(group).toHaveCount(1);
  await expect(group.locator("summary")).toHaveText("Note Public router without login · 2");
  await group.locator("summary").click();
  await expect(group.getByRole("button")).toHaveText(["app", "other"]);

  await group.getByRole("button", { name: "other" }).click();

  await expectSelected(page, "other", "app");
});

test("the Findings section says what a finding is and how they are ordered", async ({ page }) => {
  await openWith(page, withWarning);

  await expect(page.locator("h2:has-text('Findings') + p")).toHaveText("Something in the routing worth a look: errors first, then warnings, then notes.");
});

test("with no findings the Findings section says so instead of showing an empty list", async ({ page }) => {
  await openWith(page, twoHosts);

  await expect(page.locator("#section-findings .empty-note")).toHaveText("No findings: nothing in the routing needs a look.");
  await expect(page.locator("#findings li")).toHaveCount(0);
  await expect(page.locator("#findings")).toBeHidden();
  await expect(sectionBar(page).getByRole("button", { name: /^Findings/ })).toHaveText("Findings 0");
});

test("with findings the Findings section shows no empty-state line", async ({ page }) => {
  await openWith(page, withWarning);

  await expect(page.locator("#section-findings .empty-note")).toBeHidden();
  await expect(page.locator("#findings li")).toHaveCount(1);
});

// The space between each listed item and the next.
const gapsBetween = (items: Locator): Promise<readonly number[]> =>
  items.evaluateAll((all) => {
    const boxes = all.map((item) => item.getBoundingClientRect());
    return boxes.slice(1).map((box, index) => Math.round(box.top - (boxes[index]?.bottom ?? 0)));
  });

test("host cards and findings are spaced alike, a line and more room between the two sections", async ({ page }) => {
  await openWith(page, { ...twoHosts, findings: ["app", "other"].map((name) => ({ level: "note", node: `router:${name}`, title: `About ${name}` })) });

  const cards = await gapsBetween(page.locator("#hosts .host-card"));
  const findings = await gapsBetween(page.locator("#findings .finding"));
  const sections = await gapsBetween(page.locator("#pane-exposure section:not(.host-card)"));

  expect([cards, findings]).toEqual([[8], [8]]);
  expect(sections[0]).toBeGreaterThanOrEqual(16);
  await expect(page.locator("#section-findings")).toHaveCSS("border-top-style", "solid");
});

// The bar findings have: the list reads alike, and a box says nothing more.
test("a host's risk is a bar down its left side, not a box around it", async ({ page }) => {
  await openWith(page, withWarning);
  const card = hostCard(page, "app.example");

  await expect(card).toHaveCSS("border-left-width", "4px");
  await expect(card).toHaveCSS("border-top-style", "none");
  await expect(card).toHaveCSS("border-right-style", "none");
});

const edgesOf = (element: Locator): Promise<{ readonly top: number; readonly right: number; readonly bottom: number; readonly left: number }> =>
  element.evaluate((node) => {
    const { top, right, bottom, left } = node.getBoundingClientRect();
    return { top, right, bottom, left };
  });

test("a way's Trace button sits beside it, not on a line of its own", async ({ page }) => {
  await openWith(page, twoHosts);
  const way = hostCard(page, "app.example").locator(".via").first();

  const [text, button] = await Promise.all([edgesOf(way.locator("span").first()), edgesOf(way.getByRole("button"))]);

  expect(button.left, "right of the text").toBeGreaterThan(text.right - 1);
  expect(button.top, "level with it").toBeLessThan(text.bottom);
});

// The hosts are what the tab is for; the findings explain them.
test("the Exposure tab lists the hosts before the findings", async ({ page }) => {
  await openWith(page, withFinding);
  const topOf = async (locator: Locator): Promise<number> => (await locator.boundingBox())?.y ?? 0;

  expect(await topOf(page.locator("#hosts")), "hosts above findings").toBeLessThan(await topOf(page.locator("#findings")));
});

// The panel agrees with the graph: a note about a red row is red too, its level word included.
test("a finding about a router drawn as a danger has a danger bar and level word", async ({ page }) => {
  await openWith(page, { ...publicWithoutLogin, findings: [{ level: "note", node: "router:app", title: "Public router without login" }] });
  const finding = page.locator("#findings .finding");
  const danger = await dangerOf(page);

  expect(await finding.evaluate((node) => getComputedStyle(node).borderLeftColor), "bar").toBe(danger);
  await expect(finding.locator(".level")).toHaveText("Note");
  expect(await finding.locator(".level").evaluate((node) => getComputedStyle(node).color), "level word").toBe(danger);
});

// Findings come with Traefik's reasons; the "<b>bold</b>" middleware name
// (e2e/dynamic.yaml) must arrive as literal text.
test("the Exposure tab lists findings, Traefik's errors as text", async ({ page }) => {
  await openLoaded(page);

  const findings = page.locator("#findings");
  await expect(findings).toContainText("hell@file");
  await expect(findings).toContainText('middleware "<b>bold</b>@file" does not exist');
  await expect(findings.locator("b")).toHaveCount(0);
});

// The entrypoint's own middleware runs first: a chip badged ep, before the router's.
const publicWithEntryPointMiddleware = {
  ...publicWithoutLogin,
  nodes: publicWithoutLogin.nodes.map((node) =>
    node.kind === "router" ? { ...node, middlewares: ["headers@file"], entryPointMiddlewares: 1 } : node,
  ),
} satisfies GraphJSON;

test("the Exposure tab lists each host with its risk, its ways in and their gates", async ({ page }) => {
  await openWith(page, publicWithEntryPointMiddleware);

  const card = page.locator("#hosts .host-card");
  await expect(card).toHaveClass(/\brisk-danger\b/);
  await expect(card).toContainText("any host");
  await expect(card).toContainText("Internet, web");
  await expect(card.locator(".chip.ep")).toContainText("headers");
  await expect(card.locator(".chip.gap")).toContainText("no login");
});

// WCAG 2.5.8: a target is at least 24 CSS pixels each way.
test("every button in the panel is at least 24px tall", async ({ page }) => {
  await openWith(page, publicWithoutLogin);

  const heights = await page.locator("#hosts button, #findings button").evaluateAll((buttons) =>
    buttons.map((button) => Math.round(button.getBoundingClientRect().height)),
  );

  expect(heights.length).toBeGreaterThan(1);
  expect(heights.filter((height) => height < 24)).toEqual([]);
});

test("a finding of a kind found once is named by its title and its node", async ({ page }) => {
  await openWith(page, withWarning);

  await expect(page.locator("#findings .finding").getByRole("button", { name: /Tried before a login.*app/ })).toHaveCount(1);
});

test("the Trace button of a way in to any host is named so", async ({ page }) => {
  await openWith(page, publicWithoutLogin);

  await expect(page.locator("#hosts .via").getByRole("button", { name: "Trace any host on web" })).toHaveCount(1);
});
