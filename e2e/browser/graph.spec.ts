import { expect, type Locator, type Page, type Route, test } from "@playwright/test";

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

// Broken routes are what the tool is for: list them with Traefik's reasons.
// The "<b>bold</b>" middleware name must arrive as literal text.
test("lists routers that are not enabled, with Traefik's errors as text", async ({ page }) => {
  await page.goto("/");

  const problemList = page.locator("#problems");
  await expect(problemList).toContainText("broken@file");
  await expect(problemList).toContainText('middleware "<b>bold</b>@file" does not exist');
  await expect(problemList.locator("b")).toHaveCount(0);
});

test("refresh button loads the graph again", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#status")).toHaveText(/^Loaded/);

  const reload = page.waitForRequest("**/api/graph", { timeout: 5000 });
  await page.locator("#refresh").click();

  await reload;
  await expect(page.locator("#status")).toHaveText(/^Loaded/);
});

// Two refreshes in a row: the slower, older response must not overwrite the newer one.
test("a slow earlier refresh does not overwrite a newer one", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#status")).toHaveText(/^Loaded/);
  const slowAnswered = Promise.withResolvers<undefined>();
  const slowOld = async (route: Route): Promise<void> => {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await route.fulfill({ json: graphWithRouters(["old@file"]) });
    slowAnswered.resolve(undefined);
  };
  const fastNew = (route: Route): Promise<void> => route.fulfill({ json: graphWithRouters(["new-a@file", "new-b@file"]) });
  const replies = [slowOld, fastNew].values(); // one reply per refresh, in order
  await page.route("**/api/graph", (route) => (replies.next().value ?? fastNew)(route));

  await page.locator("#refresh").click();
  await page.locator("#refresh").click();
  await slowAnswered.promise;

  await expect(page.locator("#status")).toHaveText("Loaded 2 nodes, 0 edges");
});

const graphWithRouters = (names: readonly string[]) => ({
  nodes: names.map((name) => ({ id: `router:${name}`, kind: "router", name, status: "enabled" })),
  edges: [],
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

  await test.info().attach("before refresh", { body: before, contentType: "image/png" });
  await test.info().attach("after refresh", { body: after, contentType: "image/png" });
  // Anti-aliased node edges vary by up to ~1.5% between draws; the layout bug
  // this guards against drops the overlap to ~0.4.
  expect(await nodeAreaOverlap(page, before, after), "nodes moved or resized after refresh").toBeGreaterThan(0.95);
});

// Share of node-coloured pixels the two screenshots have in common
// (intersection over union). Compares node positions and sizes only: label
// text is grey/black and may be anti-aliased differently between draws.
const nodeAreaOverlap = async (page: Page, first: Buffer, second: Buffer): Promise<number> => {
  const [maskA, maskB] = await Promise.all([nodeMask(page, first), nodeMask(page, second)]);
  const both = maskA.filter((isNode, i) => isNode && maskB[i] === true).length;
  const either = maskA.filter((isNode, i) => isNode || maskB[i] === true).length;
  return either === 0 ? 0 : both / either;
};

const nodePixelCount = async (page: Page, screenshot: Buffer): Promise<number> =>
  (await nodeMask(page, screenshot)).filter(Boolean).length;

// Per pixel: is it node-coloured? Decoded in the browser, which has the PNG codec.
const nodeMask = (page: Page, screenshot: Buffer): Promise<readonly boolean[]> =>
  page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const image = await createImageBitmap(new Blob([bytes]));
    const context = new OffscreenCanvas(image.width, image.height).getContext("2d");
    context?.drawImage(image, 0, 0);
    const pixels = context?.getImageData(0, 0, image.width, image.height).data ?? new Uint8ClampedArray();
    const isColoured = (rgb: Uint8ClampedArray): boolean => Math.max(...rgb) - Math.min(...rgb) > 60;
    return Array.from({ length: pixels.length / 4 }, (_, i) => isColoured(pixels.subarray(i * 4, i * 4 + 3)));
  }, screenshot.toString("base64"));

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

// The page shows one generic message; the console says why, for debugging.
([
  ["the app answers 502", (route: Route) => route.fulfill({ status: 502, body: "routing data unavailable" }), "HTTP 502"],
  ["the request fails", (route: Route) => route.abort("connectionrefused"), "Failed to fetch"],
  ["the app answers JSON of the wrong shape", (route: Route) => route.fulfill({ json: {} }), "unexpected shape"],
] as const).forEach(([failure, handle, reason]) => {
  test(`reports unavailable routing data when ${failure}`, async ({ page }) => {
    await page.route("**/api/graph", handle);

    await page.goto("/");

    await expect(page.locator("#status")).toHaveText("Routing data unavailable");
    await expect.poll(async () => warnings(page)).toContainEqual(expect.stringContaining(reason));
  });
});

const warnings = async (page: Page): Promise<readonly string[]> =>
  (await page.consoleMessages()).filter((m) => m.type() === "warning").map((m) => m.text());

// Old data must not pass for current: after a failed refresh nothing stale stays visible.
test("a failed refresh clears the graph and the problem list", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#problems li").first()).toBeVisible();
  await page.route("**/api/graph", (route) => route.fulfill({ status: 502, body: "routing data unavailable" }));

  await page.locator("#refresh").click();

  await expect(page.locator("#status")).toHaveText("Routing data unavailable");
  await expect(page.locator("#problems li")).toHaveCount(0);
  expect(await nodePixelCount(page, await settledScreenshot(page.locator("#graph"))), "graph still drawn").toBe(0);
});
