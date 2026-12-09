import { expect, type Locator, type Page, type Route, test } from "@playwright/test";

import type { GraphJSON } from "../../internal/web/ui/src/graph.ts";
import { nodeColours } from "../../internal/web/ui/src/style.ts";

const openLoaded = async (page: Page): Promise<void> => {
  await page.goto("/");
  await expect(page.locator("#status")).toHaveText(/^Loaded/);
};

const refreshGraph = async (page: Page): Promise<void> => {
  await page.locator("#refresh").click();
  await expect(page.locator("#status")).toHaveText(/^Loaded/);
};

test("loads and draws the routing graph", async ({ page }) => {
  await page.goto("/");

  await expect(page.locator("#status")).toHaveText(/^Loaded \d+ nodes, \d+ edges$/);
  await expect(page.locator("#graph canvas").first()).toBeVisible();
});

// The strict CSP (no inline scripts/styles, same origin only) must not break
// the page; a violation would mean something is blocked or injected.
test("runs without Content Security Policy violations", async ({ page }) => {
  await openLoaded(page);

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
  await openLoaded(page);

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

  await expect(page.locator("#status")).toHaveText(/^Loaded/);
  await expect(page.locator("#refresh")).toBeEnabled();
});

// Feedback while fetching. The click sets it synchronously, so a refresh test
// waiting for "Loaded" waits for the new load, not the old text.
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
  await openLoaded(page);
  const before = await settledScreenshot(page.locator("#graph"));

  await refreshGraph(page);
  const after = await settledScreenshot(page.locator("#graph"));

  await test.info().attach("before refresh", { body: before, contentType: "image/png" });
  await test.info().attach("after refresh", { body: after, contentType: "image/png" });
  // Anti-aliased node edges vary by up to ~1.5% between draws; the layout bug
  // this guards against drops the overlap to ~0.4.
  expect(await nodeAreaOverlap(page, before, after), "nodes moved or resized after refresh").toBeGreaterThan(0.95);
});

const chain = {
  nodes: [
    { id: "entrypoint:web", kind: "entrypoint", name: "web" },
    { id: "router:app", kind: "router", name: "app", status: "enabled" },
    { id: "service:app", kind: "service", name: "app" },
  ],
  edges: [
    { from: "entrypoint:web", to: "router:app" },
    { from: "router:app", to: "service:app" },
  ],
};

const openWith = async (page: Page, graph: GraphJSON): Promise<void> => {
  await page.route("**/api/graph", (route) => route.fulfill({ json: graph }));
  await openLoaded(page);
};

type Rgb = readonly [number, number, number];

const rgbOf = (hex: string): Rgb => [channel(hex, 1), channel(hex, 3), channel(hex, 5)];

const channel = (hex: string, start: number): number => Number.parseInt(hex.slice(start, start + 2), 16);

const entrypointBlue = rgbOf(nodeColours.entrypoint);
const routerGreen = rgbOf(nodeColours.enabled);
const servicePurple = rgbOf(nodeColours.service);

test("requests flow left to right: entrypoint, then router, then service", async ({ page }) => {
  await openWith(page, chain);

  const screenshot = await settledScreenshot(page.locator("#graph"));
  const [entrypoint = 0, router = 0, service = 0] = await Promise.all(
    [entrypointBlue, routerGreen, servicePurple].map(async (colour) => (await centreOf(page, screenshot, colour)).x),
  );

  expect(router - entrypoint, "router right of the entrypoint").toBeGreaterThan(50);
  expect(service - router, "service right of the router").toBeGreaterThan(50);
});

// The router's middleware "<b>bold</b>" must arrive as literal text.
const chainWithMiddlewares = {
  ...chain,
  nodes: chain.nodes.map((node) =>
    node.kind === "router" ? { ...node, middlewares: ["strip@file", "<b>bold</b>@file"] } : node,
  ),
};

const clickRouter = async (page: Page): Promise<void> => {
  const graph = page.locator("#graph");
  await graph.click({ position: await centreOf(page, await settledScreenshot(graph), routerGreen) });
};

// Details visible, ready for a test of what hides them.
const openWithRouterSelected = async (page: Page): Promise<void> => {
  await openWith(page, chain);
  await clickRouter(page);
  await expect(page.locator("#details")).toBeVisible();
};

test("clicking a router shows its details, Traefik's names as text", async ({ page }) => {
  await openWith(page, chainWithMiddlewares);

  await clickRouter(page);

  const details = page.locator("#details");
  await expect(details).toBeVisible();
  await expect(details).toContainText("app");
  await expect(details).toContainText("enabled");
  await expect(details).toContainText("strip@file");
  await expect(details).toContainText("<b>bold</b>@file");
  await expect(details.locator("b")).toHaveCount(0);
});

// Status is shown by colour: selecting a router must not repaint it.
test("a clicked router keeps its status colour", async ({ page }) => {
  await openWith(page, chain);
  const graph = page.locator("#graph");
  const before = await centreOf(page, await settledScreenshot(graph), routerGreen);

  await clickRouter(page);

  const after = await centreOf(page, await settledScreenshot(graph), routerGreen);
  expect(after.x, "router no longer green").toBeCloseTo(before.x, 0);
});

test("clicking the background hides the details", async ({ page }) => {
  await openWithRouterSelected(page);

  await page.locator("#graph").click({ position: { x: 5, y: 5 } });

  await expect(page.locator("#details")).toBeHidden();
});

// Centre of the pixels in exactly this colour (a node's fill).
// Screenshot pixels are CSS pixels at Desktop Chrome's device scale factor of 1.
const centreOf = async (page: Page, screenshot: Buffer, colour: Rgb): Promise<{ x: number; y: number }> => {
  const { width, indexes } = await pixelsIn(page, screenshot, colour);
  expect(indexes.length, `no pixels in rgb(${colour.join(", ")})`).toBeGreaterThan(0);
  return { x: mean(indexes.map((i) => i % width)), y: mean(indexes.map((i) => Math.floor(i / width))) };
};

const mean = (values: readonly number[]): number => values.reduce((sum, v) => sum + v, 0) / values.length;

// Share of node-coloured pixels the two screenshots have in common
// (intersection over union). Compares node positions and sizes only: label
// text is grey/black and may be anti-aliased differently between draws.
const nodeAreaOverlap = async (page: Page, first: Buffer, second: Buffer): Promise<number> => {
  const [inFirst, inSecond] = await Promise.all([nodePixelSet(page, first), nodePixelSet(page, second)]);
  const inBoth = [...inFirst].filter((i) => inSecond.has(i)).length;
  const inEither = inFirst.size + inSecond.size - inBoth;
  return inEither === 0 ? 0 : inBoth / inEither;
};

const nodePixelCount = async (page: Page, screenshot: Buffer): Promise<number> =>
  (await nodePixelSet(page, screenshot)).size;

const nodePixelSet = async (page: Page, screenshot: Buffer): Promise<ReadonlySet<number>> =>
  new Set((await pixelsIn(page, screenshot, "any node colour")).indexes);

// One exact colour (a node's fill), or any node colour: saturated, unlike the
// grey/black labels, edges and background.
type PixelColour = Rgb | "any node colour";

// The indexes of the pixels in this colour. Decoded in the browser, which has
// the PNG codec, so only the matches come back instead of one value per pixel.
const pixelsIn = (
  page: Page,
  screenshot: Buffer,
  colour: PixelColour,
): Promise<{ width: number; indexes: readonly number[] }> =>
  page.evaluate(
    async ([base64, wanted]) => {
      const decode = async (png: string): Promise<{ width: number; pixels: Uint8ClampedArray }> => {
        const image = await createImageBitmap(new Blob([Uint8Array.from(atob(png), (char) => char.charCodeAt(0))]));
        const context = new OffscreenCanvas(image.width, image.height).getContext("2d");
        context?.drawImage(image, 0, 0);
        const pixels = context?.getImageData(0, 0, image.width, image.height).data ?? new Uint8ClampedArray();
        return { width: image.width, pixels };
      };
      const isWanted = (rgb: Uint8ClampedArray): boolean =>
        wanted === "any node colour"
          ? Math.max(...rgb) - Math.min(...rgb) > 60
          : rgb.every((value, channel) => value === wanted[channel]);
      const { width, pixels } = await decode(base64);
      const pixelIndexes = Array.from({ length: pixels.length / 4 }, (_, i) => i);
      return { width, indexes: pixelIndexes.filter((i) => isWanted(pixels.subarray(i * 4, i * 4 + 3))) };
    },
    [screenshot.toString("base64"), colour] as const,
  );

// Cytoscape draws in animation frames (and labels may wait for fonts): only a
// screenshot that equals the next one shows the finished drawing.
const settledScreenshot = async (locator: Locator): Promise<Buffer> => {
  const settled = Promise.withResolvers<Buffer>();
  await expect(async () => {
    const first = await locator.screenshot();
    const second = await locator.screenshot();
    expect(first.equals(second)).toBe(true);
    settled.resolve(second);
  }).toPass({ timeout: 10_000 });
  return settled.promise;
};

const answer502 = (route: Route): Promise<void> => route.fulfill({ status: 502, body: "routing data unavailable" });

// The page shows one generic message; the console says why, for debugging.
([
  ["the app answers 502", answer502, "HTTP 502"],
  ["the request fails", (route: Route) => route.abort("connectionrefused"), "Failed to fetch"],
  ["the app answers JSON of the wrong shape", (route: Route) => route.fulfill({ json: {} }), "unexpected shape"],
] as const).forEach(([failure, handle, reason]) => {
  test(`reports unavailable routing data when ${failure}`, async ({ page }) => {
    await page.route("**/api/graph", handle);

    await page.goto("/");

    await expect(page.locator("#status")).toHaveText("Routing data unavailable");
    await expect.poll(() => warnings(page)).toContainEqual(expect.stringContaining(reason));
  });
});

const warnings = async (page: Page): Promise<readonly string[]> =>
  (await page.consoleMessages()).filter((m) => m.type() === "warning").map((m) => m.text());

// Old data must not pass for current: after a failed refresh nothing stale stays visible.
test("a failed refresh clears the graph and the problem list", async ({ page }) => {
  await openLoaded(page);
  await page.route("**/api/graph", answer502);

  await page.locator("#refresh").click();

  await expect(page.locator("#status")).toHaveText("Routing data unavailable");
  await expect(page.locator("#problems li")).toHaveCount(0);
  expect(await nodePixelCount(page, await settledScreenshot(page.locator("#graph"))), "graph still drawn").toBe(0);
});

// The selected node may be gone after a reload: its details must not stay.
test("a refresh hides the details", async ({ page }) => {
  await openWithRouterSelected(page);

  await page.route("**/api/graph", answer502);
  await page.locator("#refresh").click();

  await expect(page.locator("#status")).toHaveText("Routing data unavailable");
  await expect(page.locator("#details")).toBeHidden();
});
