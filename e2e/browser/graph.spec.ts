import type { Locator } from "@playwright/test";
import { expect, test } from "./coverage.ts";
import { drawing, nodesOf, openWith, row } from "./app.ts";
import { chain, publicWithoutLogin, twoHosts } from "./graphs.ts";
import { areaOf, paletteColourOf } from "./measure.ts";

const centreXOf = async (node: Locator): Promise<number> => {
  const box = await node.boundingBox();
  expect(box, "node not drawn").not.toBeNull();
  return (box?.x ?? 0) + (box?.width ?? 0) / 2;
};

test("requests flow left to right: entrypoint, then router, then service", async ({ page }) => {
  await openWith(page, chain);

  const [entrypoint = 0, router = 0, service = 0] = await Promise.all(
    ["entrypoint", "router", "service"].map((kind) => centreXOf(nodesOf(page, kind))),
  );

  expect(router - entrypoint, "router right of the entrypoint").toBeGreaterThan(50);
  expect(service - router, "service right of the router").toBeGreaterThan(50);
});

test("+ and - zoom about the middle, 0 fits the graph again", async ({ page }) => {
  await openWith(page, twoHosts);
  const widthOf = async (node: Locator): Promise<number> => (await areaOf(node)).width;
  const app = row(page, "app");
  const fitted = await widthOf(app);

  // A graph this small fits at the largest scale: out first, then in.
  await page.keyboard.press("-");
  await page.keyboard.press("-");
  const zoomedOut = await widthOf(app);
  expect(zoomedOut, "zoomed out").toBeLessThan(fitted);
  await page.keyboard.press("+");
  expect(await widthOf(app), "zoomed in").toBeGreaterThan(zoomedOut);
  await page.keyboard.press("0");
  expect(await widthOf(app), "fitted").toBeCloseTo(fitted, 1);
});

test("the wheel zooms the drawing", async ({ page }) => {
  await openWith(page, chain);
  const before = await nodesOf(page, "router").boundingBox();

  await drawing(page).hover({ position: { x: 5, y: 5 } });
  await page.mouse.wheel(0, 300);

  await expect.poll(async () => (await nodesOf(page, "router").boundingBox())?.width).toBeLessThan(before?.width ?? 0);
});

test("dragging the background pans the drawing", async ({ page }) => {
  await openWith(page, chain);
  const before = await centreXOf(nodesOf(page, "router"));

  await page.mouse.move(5, 300);
  await page.mouse.down();
  await page.mouse.move(105, 300, { steps: 5 });
  await page.mouse.up();

  expect((await centreXOf(nodesOf(page, "router"))) - before).toBeCloseTo(100, 0);
});

// A press whose release the drawing never sees (a context menu takes it):
// moving the mouse afterwards without a button is no drag.
test("moving the mouse with no button held after a lost release doesn't pan", async ({ page }) => {
  await openWith(page, chain);
  const before = await centreXOf(nodesOf(page, "router"));

  await drawing(page).dispatchEvent("pointerdown", { pointerId: 1, isPrimary: true, clientX: 5, clientY: 300, buttons: 1 });
  await page.mouse.move(5, 300);
  await page.mouse.move(105, 300, { steps: 5 });

  expect((await centreXOf(nodesOf(page, "router"))) - before).toBeCloseTo(0, 0);
});

test("a router serving the Internet without a login is drawn as a danger", async ({ page }) => {
  await openWith(page, publicWithoutLogin);

  const router = nodesOf(page, "router");
  await expect(router).toHaveClass(/\brisk-danger\b/);
  await expect(router).toContainText("no login");
});

// The focus ring outranks the border a box's kind or risk gives it.
test("a focused entrypoint or risky router shows the focus ring", async ({ page }) => {
  await openWith(page, publicWithoutLogin);
  const focusColour = await paletteColourOf(page, "--focus");

  expect(await focusedStrokeOf(nodesOf(page, "entrypoint")), "entrypoint").toBe(focusColour);
  expect(await focusedStrokeOf(nodesOf(page, "router")), "router").toBe(focusColour);
});

const focusedStrokeOf = async (node: Locator): Promise<string> => {
  await node.focus();
  return node.locator(":first-child").evaluate((box) => getComputedStyle(box).stroke);
};

// The graph fills the window; a window that changes size gets it fitted again, unless the user moved the view.
test("resizing the window fits an untouched graph again", async ({ page }) => {
  await openWith(page, chain);
  const before = await nodesOf(page, "router").boundingBox();

  await page.setViewportSize({ width: 700, height: 500 });

  await expect.poll(async () => (await nodesOf(page, "router").boundingBox())?.width).not.toBe(before?.width);
});

test("resizing the window leaves a view the user zoomed alone", async ({ page }) => {
  await openWith(page, chain);
  await drawing(page).hover({ position: { x: 5, y: 5 } });
  await page.mouse.wheel(0, 300);
  const zoomed = await page.locator("#viewport").getAttribute("transform");

  await page.setViewportSize({ width: 700, height: 500 });
  await page.waitForTimeout(300);

  expect(await page.locator("#viewport").getAttribute("transform")).toBe(zoomed);
});

test("a pill's text fits inside the pill", async ({ page }) => {
  await openWith(page, publicWithoutLogin);

  const overflows = await page.locator("#nodes .pill-text").evaluateAll((texts) =>
    texts.flatMap((text) => {
      const pill = text.previousElementSibling?.getBoundingClientRect();
      return pill !== undefined && text.getBoundingClientRect().width > pill.width ? [text.textContent] : [];
    }),
  );

  expect(overflows).toEqual([]);
});

// SVG focus doesn't scroll anything: the view itself brings a focused box in.
const rightEdgeOf = async (locator: Locator): Promise<number> => {
  const box = await locator.boundingBox();
  return box === null ? 0 : box.x + box.width;
};

test("tabbing to a box beyond the edge pans it into view", async ({ page }) => {
  await openWith(page, chain);
  await drawing(page).hover({ position: { x: 5, y: 5 } });
  await page.mouse.wheel(0, -1500);
  const service = nodesOf(page, "service");
  const edge = await rightEdgeOf(drawing(page));
  expect(await rightEdgeOf(service), "starts off screen").toBeGreaterThan(edge);

  await service.focus();

  expect(await rightEdgeOf(service)).toBeLessThanOrEqual(edge);
});
