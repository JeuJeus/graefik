import { expect, type Locator, type Route, test } from "@playwright/test";

test("loads and draws the routing graph", async ({ page }) => {
  await page.goto("/");

  await expect(page.locator("#status")).toHaveText(/^Loaded \d+ nodes, \d+ edges$/);
  await expect(page.locator("#graph canvas").first()).toBeVisible();
});

// The strict CSP (no inline scripts/styles, same origin only) must not break
// the page; a violation would mean something is blocked or injected.
test("runs without Content Security Policy violations", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#status")).toHaveText(/^Loaded/);

  const violations = (await page.consoleMessages())
    .map((m) => m.text())
    .filter((text) => text.includes("Content Security Policy"));
  expect(violations).toEqual([]);
});

// e2e/dynamic.yaml has a router named "<img src=x onerror=alert(1)>" with a
// middleware "<b>bold</b>" (Traefik's error message repeats it). Such names
// may only ever be text: checked in the DOM, since the CSP alone would only
// block execution, not the injection itself.
test("renders HTML in Traefik names as text, never as markup", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#status")).toHaveText(/^Loaded/);

  await expect(page.locator("img")).toHaveCount(0);
  await expect(page.locator("b")).toHaveCount(0);
});

test("refresh button loads the graph again", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#status")).toHaveText(/^Loaded/);

  const reload = page.waitForRequest("**/api/graph", { timeout: 5000 });
  await page.locator("#refresh").click();

  await reload;
  await expect(page.locator("#status")).toHaveText(/^Loaded/);
});

// Feedback while fetching; also what the refresh tests wait on, since the
// "Loaded ..." text is the same before and after a refresh.
test("shows Loading… while the graph is fetched", async ({ page }) => {
  await page.route("**/api/graph", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await route.continue();
  });

  await page.goto("/");

  await expect(page.locator("#status")).toHaveText("Loading…");
  await expect(page.locator("#status")).toHaveText(/^Loaded/);
});

// Same data, deterministic layout: a refresh must not move, grow or shrink anything.
test("refresh with unchanged data keeps the drawing identical", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#status")).toHaveText(/^Loaded/);
  const before = await settledScreenshot(page.locator("#graph"));

  const reload = page.waitForResponse("**/api/graph");
  await page.locator("#refresh").click();
  await reload;
  await expect(page.locator("#status")).toHaveText(/^Loaded/);
  const after = await settledScreenshot(page.locator("#graph"));

  expect(after.equals(before), "drawing changed after refresh").toBe(true);
});

// Cytoscape draws in animation frames (and labels may wait for fonts): only a
// screenshot that equals the next one shows the finished drawing.
const settledScreenshot = async (locator: Locator): Promise<Buffer> => {
  await expect(async () => {
    const first = await locator.screenshot();
    const second = await locator.screenshot();
    expect(first.equals(second)).toBe(true);
  }).toPass({ timeout: 10_000 });
  return locator.screenshot();
};

([
  ["the app answers 502", (route: Route) => route.fulfill({ status: 502, body: "routing data unavailable" })],
  ["the request fails", (route: Route) => route.abort("connectionrefused")],
] as const).forEach(([failure, handle]) => {
  test(`reports unavailable routing data when ${failure}`, async ({ page }) => {
    await page.route("**/api/graph", handle);

    await page.goto("/");

    await expect(page.locator("#status")).toHaveText("Routing data unavailable");
  });
});
