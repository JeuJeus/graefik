import type { GraphJSON, WayJSON } from "../../internal/web/ui/src/model/graph.ts";
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./coverage.ts";
import { drawing, expectNothingSelected, expectSelected, hostCard, hostName, nodesOf, openWith, openWithAppSelected, row } from "./app.ts";
import { chain, twoHosts } from "./graphs.ts";
import { type Box, boxOf } from "./measure.ts";

test("clicking a router lights the ways into its host and marks the host's card on Exposure", async ({ page }) => {
  await openWith(page, twoHosts);
  await page.getByRole("tab", { name: "Lanes" }).click();

  await row(page, "app").click();

  await expectSelected(page, "app", "other");
  await expect(page.getByRole("tab", { name: "Exposure" })).toHaveAttribute("aria-selected", "true");
  await expect(hostCard(page, "app.example")).toHaveAttribute("aria-current", "true");
  await expect(hostCard(page, "other.example")).not.toHaveAttribute("aria-current", "true");
});

// Nodes are buttons: reachable with Tab, and Enter selects them too.
test("a router is selected with the keyboard as well", async ({ page }) => {
  await openWith(page, twoHosts);

  await row(page, "app").focus();
  await page.keyboard.press("Enter");

  await expectSelected(page, "app", "other");
});

const lookOf = (node: Locator): Promise<string> =>
  node.locator(":first-child").evaluate((box) => {
    const style = getComputedStyle(box);
    return `${style.fill} ${style.stroke} ${style.strokeDasharray}`;
  });

// A router's border shows its state: selecting it must not repaint it.
test("a clicked router keeps its look", async ({ page }) => {
  await openWith(page, chain);
  const router = nodesOf(page, "router");
  const before = await lookOf(router);

  await router.click();

  expect(await lookOf(router), "router repainted").toBe(before);
});

// web redirects to websecure, and app is served on both: two ways, neither redirected.
const appOnBoth = {
  nodes: [
    { id: "entrypoint:web", kind: "entrypoint", name: "web", zone: "public", redirectTo: "entrypoint:websecure" },
    { id: "entrypoint:websecure", kind: "entrypoint", name: "websecure", zone: "public" },
    {
      id: "router:app",
      kind: "router",
      name: "app",
      status: "enabled",
      hosts: ["app.example"],
      ways: ["web", "websecure"].map((name): WayJSON => ({ entryPoint: `entrypoint:${name}`, guard: "none" })),
    },
    { id: "service:app", kind: "service", name: "app" },
  ],
  edges: [
    { from: "entrypoint:web", to: "router:app" },
    { from: "entrypoint:websecure", to: "router:app" },
    { from: "router:app", to: "service:app" },
  ],
} satisfies GraphJSON;

test("selecting a host lights only the edges its ways run along, not the redirect between its entrypoints", async ({ page }) => {
  await openWith(page, appOnBoth);

  await row(page, "app").first().click();

  await expect(page.locator("#edges .edge.lit")).toHaveCount(4);
  await expect(page.locator("#edges .edge.redirect")).not.toHaveClass(/\blit\b/);
});

test("a lit box says it is pressed, the others that they are not", async ({ page }) => {
  await openWith(page, twoHosts);

  await row(page, "app").first().click();

  await expect(page.locator("#nodes .node.lit")).not.toHaveCount(0);
  await expect(page.locator("#nodes .node:not(.lit)[aria-pressed=\"false\"]")).not.toHaveCount(0);
  await expect(page.locator("#nodes .node.lit:not([aria-pressed=\"true\"])")).toHaveCount(0);
});

test("clicking the background clears the selection", async ({ page }) => {
  await openWithAppSelected(page);

  await drawing(page).click({ position: { x: 5, y: 5 } });

  await expectNothingSelected(page);
});

test("a host card's name selects its ways in the graph", async ({ page }) => {
  await openWith(page, twoHosts);

  await hostName(page, "app.example").click();

  await expectSelected(page, "app", "other");
  await expect(hostCard(page, "app.example")).toHaveAttribute("aria-current", "true");
});

// Zooms in at the top left corner, then drags that corner to the bottom right.
const zoomAndDragOff = async (page: Page, area: Box): Promise<void> => {
  await drawing(page).hover({ position: { x: 10, y: 10 } });
  await page.mouse.wheel(0, -600);
  await page.mouse.down();
  await page.mouse.move(area.x + area.width - 10, area.y + area.height - 10, { steps: 5 });
  await page.mouse.up();
};

const isInside = (box: Box, area: Box): boolean => box.x >= area.x && box.x + box.width <= area.x + area.width;

// Zoomed in and dragged off: the selection must come into view.
test("selecting in the panel brings the lit boxes into view", async ({ page }) => {
  await openWith(page, twoHosts);
  const area = await boxOf(drawing(page));
  await zoomAndDragOff(page, area);
  expect(isInside(await boxOf(row(page, "other")), area), "dragged off").toBe(false);

  await hostName(page, "other.example").click();

  expect(isInside(await boxOf(row(page, "other")), area), "row inside the drawing").toBe(true);
});

test("a click on a host card's path text selects the host like its name", async ({ page }) => {
  await openWith(page, twoHosts);

  await hostCard(page, "app.example").locator(".via span").first().click({ position: { x: 2, y: 2 } });

  await expectSelected(page, "app", "other");
  await expect(hostCard(page, "app.example")).toHaveAttribute("aria-current", "true");
});

test("a Trace button on a host card only traces", async ({ page }) => {
  await openWith(page, twoHosts);

  await hostCard(page, "app.example").getByRole("button", { name: /^Trace app.example/ }).click();

  await expect(hostCard(page, "app.example")).not.toHaveAttribute("aria-current", "true");
});

test("selecting text on a host card does not select the host", async ({ page }) => {
  await openWith(page, twoHosts);

  const text = await boxOf(hostCard(page, "app.example").locator(".via span").first());
  await page.mouse.move(text.x + 1, text.y + text.height / 2);
  await page.mouse.down();
  await page.mouse.move(text.x + text.width - 1, text.y + text.height / 2, { steps: 5 });
  await page.mouse.up();

  await expect(hostCard(page, "app.example")).not.toHaveAttribute("aria-current", "true");
});
