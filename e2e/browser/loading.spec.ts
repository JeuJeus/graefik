import type { Page, Route } from "@playwright/test";
import { expect, test } from "./coverage.ts";
import { drawing, expectLoaded, expectNothingSelected, nodesOf, openLoaded, openWithAppSelected, refreshGraph } from "./app.ts";
import { openApp } from "./open.ts";
import { cspViolationsOf } from "./csp.ts";
import { unloadedStylesheetsOf } from "./stylesheets.ts";

test("loads and draws the routing graph", async ({ page }) => {
  await openApp(page, "/");

  await expect(page.locator("#status")).toHaveText(/^\d+ hosts? reachable from the internet, \d+ without a login(; \d+ of unknown reach)?\. \d+ findings?\.$/);
  await expect(nodesOf(page).first()).toBeVisible();
});

// The strict CSP (no inline scripts/styles, same origin only) must not break
// the page; a violation would mean something is blocked or injected.
test("runs without Content Security Policy violations", async ({ page }) => {
  await openLoaded(page);

  expect(await cspViolationsOf(page)).toEqual([]);
});

// The check above is worth nothing if it misses a violation: each browser
// words its report differently.
test("an injected inline script counts as a Content Security Policy violation", async ({ page }) => {
  await openLoaded(page);

  await page.evaluate(() => {
    document.body.append(Object.assign(document.createElement("script"), { textContent: "void 0" }));
  });

  await expect.poll(() => cspViolationsOf(page)).not.toEqual([]);
});

// The styles are split by area: a stylesheet the server or the build forgets
// would leave its part of the page unstyled without any error.
test("loads every stylesheet the page links", async ({ page }) => {
  await openLoaded(page);

  await expect(page.locator('link[rel="stylesheet"]')).not.toHaveCount(0);
  expect(await unloadedStylesheetsOf(page)).toEqual([]);
});

// e2e/dynamic.yaml has a router named "<img src=x onerror=alert(1)>" with a
// middleware "<b>bold</b>" (Traefik's error message repeats it). Such names
// may only ever be text: checked in the DOM, since the CSP alone would only
// block execution, not the injection itself.
test("renders HTML in Traefik names as text, never as markup", async ({ page }) => {
  await openLoaded(page);

  await expect(page.locator("img")).toHaveCount(0);
  await expect(page.locator("b")).toHaveCount(0);
});

test("refresh button loads the graph again", async ({ page }) => {
  await openLoaded(page);

  const reload = page.waitForRequest("**/api/graph", { timeout: 5000 });
  await refreshGraph(page);

  await reload;
});

// One load at a time, so a slower earlier response cannot overwrite a newer one:
// the button stays disabled until the running load has finished.
test("refresh is disabled while a load is running", async ({ page }) => {
  await openLoaded(page);
  const release = Promise.withResolvers<undefined>();
  await page.route("**/api/graph", async (route) => {
    await release.promise;
    await route.continue();
  });

  await page.locator("#refresh").click();
  await expect(page.locator("#refresh")).toBeDisabled();
  release.resolve(undefined);

  await expectLoaded(page);
});

// Feedback while fetching. The click sets it synchronously, so a refresh test
// waiting for the load waits for the new one, not the old text.
test("shows Loading… while the graph is fetched", async ({ page }) => {
  await page.route("**/api/graph", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await route.continue();
  });

  await openApp(page, "/");

  await expect(page.locator("#status")).toHaveText("Loading…");
  await expectLoaded(page);
});

// Same data, deterministic layout: a refresh must not move, grow or shrink anything.
test("refresh with unchanged data keeps the drawing identical", async ({ page }) => {
  await openLoaded(page);
  const before = await drawing(page).innerHTML();

  await refreshGraph(page);

  expect(await drawing(page).innerHTML(), "drawing changed after refresh").toBe(before);
});

const answer502 = (route: Route): Promise<void> => route.fulfill({ status: 502, body: "routing data unavailable" });

// The page shows one generic message; the console says why, for debugging,
// in the browser's own words for a failed request (Chromium's, then Firefox's).
([
  ["the app answers 502", answer502, /HTTP 502/],
  ["the request fails", (route: Route) => route.abort("connectionrefused"), /Failed to fetch|NetworkError when attempting to fetch/],
  ["the app answers JSON of the wrong shape", (route: Route) => route.fulfill({ json: {} }), /unexpected shape/],
] as const).forEach(([failure, handle, reason]) => {
  test(`reports unavailable routing data when ${failure}`, async ({ page }) => {
    await page.route("**/api/graph", handle);

    await openApp(page, "/");

    await expect(page.locator("#status")).toHaveText("Routing data unavailable");
    await expect.poll(() => warnings(page)).toContainEqual(expect.stringMatching(reason));
  });
});

const warnings = async (page: Page): Promise<readonly string[]> =>
  (await page.consoleMessages()).filter((m) => m.type() === "warning").map((m) => m.text());

// Old data must not pass for current: after a failed refresh nothing stale stays visible.
test("a failed refresh clears the graph, the findings and the hosts", async ({ page }) => {
  await openLoaded(page);
  await page.route("**/api/graph", answer502);

  await page.locator("#refresh").click();

  await expect(page.locator("#status")).toHaveText("Routing data unavailable");
  await expect(page.locator("#findings li")).toHaveCount(0);
  await expect(page.locator("#hosts .host-card")).toHaveCount(0);
  await expect(nodesOf(page), "graph still drawn").toHaveCount(0);
});

// The selected boxes may be gone after a reload: the selection must not stay.
test("a refresh clears the selection", async ({ page }) => {
  await openWithAppSelected(page);

  await page.route("**/api/graph", answer502);
  await page.locator("#refresh").click();

  await expect(page.locator("#status")).toHaveText("Routing data unavailable");
  await expectNothingSelected(page);
});
