import { expect, type Page, test } from "@playwright/test";

test("the demo shows its sample at once, labelled as a demo, with a link to the repository", async ({ page }) => {
  await page.goto("/demo.html");

  await expect(page.locator("#status")).toHaveText(/hosts? reachable from the internet/);
  const bar = page.getByRole("region", { name: "About this demo" });
  await expect(bar.locator(".demo-tab").first()).toHaveText("Graefik demo");
  const repository = bar.getByRole("link", { name: /GitHub/ });
  await expect(repository).toHaveAttribute("href", "https://github.com/JeuJeus/graefik");
  // In the start page's frame a same-frame navigation would be blocked by its policy.
  await expect(repository).toHaveAttribute("target", "_blank");
});

test("the demo bar says in one line that it is the full Graefik in WebAssembly on sample data", async ({ page }) => {
  await page.goto("/demo.html");

  const caption = page.locator("#demo-bar .demo-toolbar p");
  await expect(caption).toHaveText("The full Graefik, compiled to WebAssembly, on sample data instead of a Traefik instance.");
  expect(await caption.evaluate((element) => Math.round(element.getBoundingClientRect().height) <= Math.ceil(parseFloat(getComputedStyle(element).lineHeight) + parseFloat(getComputedStyle(element).paddingTop) * 2))).toBe(true);
});

test("Restore sample data brings the sample back after another snapshot was loaded", async ({ page }) => {
  await page.goto("/demo.html");
  await expect(page.locator("#status")).toHaveText(/reachable/);
  await page.getByRole("button", { name: "Load JSON" }).click();
  await page.locator("#snapshot-text").fill(JSON.stringify({ routers: [], entrypoints: [], middlewares: [], services: [], publicEntrypoints: [] }));
  await page.getByRole("button", { name: "Load snapshot" }).click();
  await expect(page.locator("#status")).toHaveText(/^0 hosts?/);

  await page.getByRole("button", { name: "Restore sample data" }).click();

  await expect(page.locator("#status")).toHaveText(/^[1-9]\d* hosts? reachable/);
});

test("the demo runs without Content Security Policy violations", async ({ page }) => {
  await page.goto("/demo.html");
  await expect(page.locator("#status")).toHaveText(/reachable/);

  const violations = (await page.consoleMessages()).map((m) => m.text()).filter((text) => text.includes("Content Security Policy"));
  expect(violations).toEqual([]);
});

// The styles are split by area: a stylesheet the server or the build forgets
// would leave its part of the page unstyled without any error.
test("loads every stylesheet the page links", async ({ page }) => {
  await page.goto("/demo.html");
  await expect(page.locator("#status")).toHaveText(/reachable/);

  const stylesheets = page.locator('link[rel="stylesheet"]');
  await expect(stylesheets).not.toHaveCount(0);
  expect(await stylesheets.evaluateAll((links) => links.filter((link) => ((link as HTMLLinkElement).sheet?.cssRules.length ?? 0) === 0).map((link) => link.getAttribute("href")))).toEqual([]);
});

test("Load JSON in the demo bar opens the snapshot dialog, and a loaded snapshot makes no request", async ({ page }) => {
  await page.goto("/demo.html");
  await expect(page.locator("#status")).toHaveText(/reachable/);
  const requestsBefore = (await page.requests()).length;

  await page.getByRole("button", { name: "Load JSON" }).click();
  await page.locator("#snapshot-text").fill(JSON.stringify({ routers: [], entrypoints: [], middlewares: [], services: [], publicEntrypoints: [] }));
  await page.getByRole("button", { name: "Load snapshot" }).click();

  await expect(page.locator("#status")).toHaveText(/^0 hosts?/);
  expect((await page.requests()).length).toBe(requestsBefore);
});

test("the start page embeds the demo in place of the screenshot", async ({ page }) => {
  await page.goto("/");

  await expect(page.locator("iframe.hero-demo")).toHaveAttribute("src", "demo.html");
  await expect(page.locator(".hero-shot img")).toHaveCount(0);
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("the start page keeps the screenshot", async ({ page }) => {
    await page.goto("/");

    await expect(page.locator(".hero-shot img:visible")).toBeVisible();
    await expect(page.locator("iframe")).toHaveCount(0);
  });
});

test("the embedded demo is live at once, with nothing to click first", async ({ page }) => {
  await page.goto("/");

  await expect(page.frameLocator("iframe.hero-demo").locator("#status")).toHaveText(/reachable/);
  await expect(page.locator(".hero-shot button")).toHaveCount(0);
});

test("the start page says the demo is the real application, and where to open it full screen", async ({ page }) => {
  await page.goto("/");

  await expect(page.locator(".hero .actions").getByRole("link", { name: "Try the live demo" })).toBeHidden(); // the demo is right below
  const caption = page.locator(".hero-shot figcaption");
  await expect(caption).toContainText(/the real Graefik/i);
  await expect(caption).toContainText("WebAssembly");
  await expect(caption.getByRole("link", { name: /Open the live demo/ })).toHaveAttribute("href", "demo.html");
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the start page keeps the screenshot and offers the demo full screen", async ({ page }) => {
    await page.goto("/");

    await expect(page.locator(".hero-shot img:visible")).toBeVisible();
    await expect(page.locator("iframe")).toHaveCount(0);
    await expect(page.locator(".hero-shot figcaption").getByRole("link", { name: /Open the live demo/ })).toBeVisible();
  });
});

// How many lines elements or a text take: the distinct tops of their boxes.
// They run in the page, so they may only use what the browser has.
const rowsOf = (elements: readonly Element[]): number => new Set(elements.map((element) => Math.round(element.getBoundingClientRect().top))).size;

const textLinesOf = (element: Element): number => {
  const range = document.createRange();
  range.selectNodeContents(element);
  return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
};

const describeOnAPhone = (width: number): void => {
  test.describe(`on a phone ${String(width)}px wide`, () => {
    test.use({ viewport: { width, height: 844 } });

    test("the navigation, the eyebrow and the hero's buttons each take one line", async ({ page }) => {
      await page.goto("/");

      expect(await page.locator(".site-header nav li").evaluateAll(rowsOf)).toBe(1);
      expect(await page.locator(".hero .actions a").evaluateAll(rowsOf)).toBe(1);
      expect(await page.locator(".eyebrow").evaluate(textLinesOf)).toBe(1);
    });

    test("the shorter labels still say where they lead", async ({ page }) => {
      await page.goto("/");

      const nav = page.getByRole("navigation", { name: "Sections" });
      const actions = page.locator(".hero .actions");
      await expect(nav.getByRole("link", { name: "Start", exact: true })).toHaveAttribute("href", "#start");
      await expect(nav.getByRole("link", { name: "Code", exact: true })).toHaveAttribute("href", "https://github.com/JeuJeus/graefik");
      const demo = actions.getByRole("link", { name: "Live demo", exact: true });
      await expect(demo).toBeVisible();
      await expect(demo).toHaveAttribute("href", "demo.html");
      await expect(demo).toHaveAttribute("target", "_blank");
      await expect(actions.getByRole("link", { name: "GitHub", exact: true })).toHaveAttribute("href", "https://github.com/JeuJeus/graefik");
    });
  });
};

// Shorter labels on phones keep the navigation, the eyebrow and the hero's
// buttons on one line each, even on a narrow phone.
describeOnAPhone(360);
describeOnAPhone(390);

test("Demo in the navigation scrolls to the embedded demo on the page", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => { scrollTo(0, document.body.scrollHeight); });

  await page.getByRole("navigation", { name: "Sections" }).getByRole("link", { name: "Demo" }).click();

  await expect(page).toHaveURL(/#demo$/);
  await expect(page.locator("#demo iframe.hero-demo")).toBeInViewport();
});

test("the site's theme toggle switches the embedded demo too", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  const demo = page.frameLocator("iframe.hero-demo");
  await expect(demo.locator("#status")).toHaveText(/reachable/);

  await page.locator("#theme-toggle").click();

  await expect(demo.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(demo.locator("#theme-name")).toHaveText("dark");
});

test("the demo's theme button switches the site around it too", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  const demo = page.frameLocator("iframe.hero-demo");
  await expect(demo.locator("#status")).toHaveText(/reachable/);

  await demo.getByRole("button", { name: "Theme: system" }).click(); // system → light
  await demo.getByRole("button", { name: "Theme: light" }).click(); // light → dark

  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator("#theme-toggle")).toHaveAttribute("aria-pressed", "true");
});

test.describe("demo page on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("is no wider than the screen; the caption is cut short instead", async ({ page }) => {
    await page.goto("/demo.html");
    await expect(page.locator("#status")).toHaveText(/reachable/);

    const widths = await page.evaluate(() => ({ page: document.documentElement.scrollWidth, screen: document.documentElement.clientWidth }));
    expect(widths.page).toBe(widths.screen);
    await expect(page.locator("#demo-bar .demo-toolbar p")).toHaveCSS("text-overflow", "ellipsis");
  });
});

// The space between two sections: from the lowest content of one to the heading of the next.
const gapBefore = (heading: Element): number => {
  const section = heading.closest("section");
  const previous = section?.previousElementSibling;
  const bottoms = previous === null || previous === undefined ? [] : [...previous.querySelectorAll("*")].map((element) => element.getBoundingClientRect().bottom);
  return Math.round(heading.getBoundingClientRect().top - Math.max(...bottoms));
};

const describeSectionGaps = (width: number): void => {
  test.describe(`at ${String(width)}px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test("Features starts as far below the demo as the other sections below theirs", async ({ page }) => {
      await page.goto("/");

      const belowDemo = await page.locator("#tabs-title").evaluate(gapBefore);
      const belowQuickStart = await page.locator("#security-title").evaluate(gapBefore);
      expect(Math.abs(belowDemo - belowQuickStart)).toBeLessThanOrEqual(2);
    });
  });
};

describeSectionGaps(1440);
describeSectionGaps(390);

// The demo page is built from the UI's page; its policy must survive that.
test("the demo page carries its own Content Security Policy", async ({ page }) => {
  await page.goto("/demo.html");

  const policy = page.locator('head meta[http-equiv="Content-Security-Policy"]');
  await expect(policy).toHaveCount(1);
  await expect(policy).toHaveAttribute("content", /script-src 'self' 'wasm-unsafe-eval';.*connect-src 'self'/);
});

const hasLoaded = (): boolean => performance.getEntriesByType("navigation").some((entry) => (entry as PerformanceNavigationTiming).loadEventEnd > 0);

const MODULE = "**/wasm/graefik.wasm";

// Holds the module back until the test lets it through, so the page can be
// looked at while it is still loading.
const holdModule = async (page: Page): Promise<PromiseWithResolvers<void>> => {
  const held: PromiseWithResolvers<void> = Promise.withResolvers();
  await page.route(MODULE, async (route) => {
    await held.promise;
    await route.continue();
  });
  return held;
};

test("the demo page settles even when the graph was drawn before its script ran", async ({ page }) => {
  const statusShown: PromiseWithResolvers<void> = Promise.withResolvers();
  await page.route("**/demo.js", async (route) => {
    await statusShown.promise;
    await route.continue();
  });
  await page.goto("/demo.html", { waitUntil: "commit" });
  await expect(page.locator("#status")).toHaveText(/reachable/);

  statusShown.resolve();

  await expect(page.getByRole("status").filter({ hasText: "Loading the demo" })).toBeHidden();
});

test("the demo page shows a loading indicator until the graph is drawn", async ({ page }) => {
  const held = await holdModule(page);
  await page.goto("/demo.html");
  const indicator = page.getByRole("status").filter({ hasText: "Loading the demo" });
  await expect(indicator).toBeVisible();

  held.resolve();

  await expect(page.locator("#status")).toHaveText(/reachable/);
  await expect(indicator).toBeHidden();
});

test("the demo page says so when the module cannot be loaded, instead of loading forever", async ({ page }) => {
  await page.route(MODULE, (route) => route.abort());
  await page.goto("/demo.html");

  const card = page.locator("#demo-card");
  await expect(card).toHaveText(/The demo didn't load\./);
  await expect(card).not.toContainText("Loading");
  await expect(card.getByRole("button", { name: "Try again" })).toBeFocused();
});

test("the start page keeps the screenshot under a loading indicator until the demo has drawn its graph", async ({ page }) => {
  const held = await holdModule(page);
  await page.goto("/");
  const stage = page.locator(".hero-shot");
  const indicator = stage.getByRole("status").filter({ hasText: "Loading the live demo" });
  await expect(indicator).toBeVisible();
  await expect(stage.locator("img:visible")).toBeVisible();
  await expect(page.locator("iframe.hero-demo")).toBeHidden();

  held.resolve();

  await expect(page.frameLocator("iframe.hero-demo").locator("#status")).toHaveText(/reachable/);
  await expect(page.locator("iframe.hero-demo")).toBeVisible();
  await expect(indicator).toBeHidden();
  await expect(stage.locator("img")).toHaveCount(0);
});

test("the start page keeps the screenshot and offers to try again when the module cannot be loaded", async ({ page }) => {
  await page.route(MODULE, (route) => route.abort());
  await page.goto("/");

  const failure = page.locator(".hero-shot .demo-card");
  await expect(failure).toContainText("The live demo didn't load.");
  await expect(failure).not.toContainText("Loading");
  await expect(failure.getByRole("link")).toHaveCount(0); // the full-screen page runs the same module
  await expect(failure.getByRole("button", { name: "Try again" })).toBeFocused();
  await expect(page.locator(".hero-shot img:visible")).toBeVisible();
  await expect(page.locator(".hero-shot img:visible")).toHaveCSS("filter", /blur/); // the message stands out as the indicator did
  await expect(page.locator("iframe")).toHaveCount(0);
});

test("the demo's module is requested only after the start page has loaded", async ({ page }) => {
  const pageWasLoaded = Promise.withResolvers<boolean>();
  await page.route(MODULE, async (route) => {
    pageWasLoaded.resolve(await page.evaluate(hasLoaded));
    await route.continue();
  });

  await page.goto("/");

  expect(await pageWasLoaded.promise).toBe(true);
});

test("the demo takes the screenshot's place at the same size, so the page does not jump", async ({ page }) => {
  const held = await holdModule(page);
  await page.goto("/");
  const stage = page.locator(".demo-stage");
  await expect(stage.getByRole("status")).toBeVisible();
  const before = await stage.boundingBox();
  const below = page.locator("#tabs");
  const positionBefore = await below.boundingBox();

  held.resolve();
  await expect(page.locator("iframe.hero-demo")).toBeVisible();

  expect(await stage.boundingBox()).toEqual(before);
  expect(await below.boundingBox()).toEqual(positionBefore);
});

test("the loading indicator stands still for visitors who prefer reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await holdModule(page);
  await page.goto("/");

  await expect(page.locator(".demo-spinner")).toHaveCSS("animation-name", "none");
});

test("the start page blurs the screenshot while the demo loads, so the indicator stands out", async ({ page }) => {
  await holdModule(page);
  await page.goto("/");

  await expect(page.locator(".hero-shot img:visible")).toHaveCSS("filter", /blur/);
});

test("the start page's Try again loads the demo again after a failure", async ({ page }) => {
  await page.route(MODULE, (route) => route.abort());
  await page.goto("/");
  await expect(page.locator(".hero-shot .demo-card")).toContainText("didn't load");
  await page.unroute(MODULE);

  await page.locator(".hero-shot").getByRole("button", { name: "Try again" }).click();

  await expect(page.frameLocator("iframe.hero-demo").locator("#status")).toHaveText(/reachable/);
});

test("the demo page blurs everything, its bar included, while it loads", async ({ page }) => {
  await holdModule(page);
  await page.goto("/demo.html");

  const cover = page.locator("#demo-loading");
  await expect(cover).toHaveCSS("backdrop-filter", /blur/);
  const [coverBox, barBox] = [await cover.boundingBox(), await page.locator("#demo-bar").boundingBox()];
  expect(coverBox?.y).toBeLessThanOrEqual(barBox?.y ?? 0);
});

test("the demo page's Try again loads it again after a failure", async ({ page }) => {
  await page.route(MODULE, (route) => route.abort());
  await page.goto("/demo.html");
  await expect(page.locator("#demo-card")).toContainText("didn't load");
  await page.unroute(MODULE);

  await page.getByRole("button", { name: "Try again" }).click();

  await expect(page.locator("#status")).toHaveText(/reachable/);
});

test("the demo page says so when loading stalls instead of spinning forever", async ({ page }) => {
  await page.clock.install();
  await holdModule(page);
  await page.goto("/demo.html");
  await expect(page.locator("#demo-card")).toContainText("Loading the demo");

  await page.clock.fastForward(60_000);

  await expect(page.locator("#demo-card")).toContainText("The demo didn't load.");
});

test("the demo page does not report a failure for a snapshot that fails to load later", async ({ page }) => {
  await page.goto("/demo.html");
  await expect(page.locator("#status")).toHaveText(/reachable/);

  await page.getByRole("button", { name: "Load JSON" }).click();
  await page.locator("#snapshot-text").fill("this is not a snapshot");
  await page.getByRole("button", { name: "Load snapshot" }).click();

  await expect(page.locator("#status")).toHaveText("Routing data unavailable");
  await expect(page.locator("#demo-loading")).toBeHidden();
});

test("the start page keeps its demo when a snapshot fails to load in it", async ({ page }) => {
  await page.goto("/");
  const demo = page.frameLocator("iframe.hero-demo");
  await expect(demo.locator("#status")).toHaveText(/reachable/);

  await demo.getByRole("button", { name: "Load JSON" }).click();
  await demo.locator("#snapshot-text").fill("this is not a snapshot");
  // The dialog lies outside the small frame's viewport, where a real click cannot reach it.
  await demo.getByRole("button", { name: "Load snapshot" }).dispatchEvent("click");

  await expect(demo.locator("#status")).toHaveText("Routing data unavailable");
  await expect(page.locator("iframe.hero-demo")).toBeVisible();
});

test("loading an invalid snapshot opens an error popup that says so and can be dismissed", async ({ page }) => {
  await page.goto("/demo.html");
  await expect(page.locator("#status")).toHaveText(/reachable/);

  await page.getByRole("button", { name: "Load JSON" }).click();
  await page.locator("#snapshot-text").fill("this is not a snapshot");
  await page.getByRole("button", { name: "Load snapshot" }).click();

  const popup = page.getByRole("alertdialog", { name: "Snapshot not loaded" });
  await expect(popup).toBeVisible();
  await expect(popup).toContainText("not a valid snapshot");
  await expect(popup).not.toContainText("this is not a snapshot");
  await page.keyboard.press("Escape");
  await expect(popup).toBeHidden();
  await expect(page.getByRole("button", { name: "Load JSON" })).toBeFocused();
});

test("the demo is not installable: it has no manifest link, since the site has no manifest", async ({ page }) => {
  await page.goto("/demo.html");
  await expect(page.locator("#status")).toHaveText(/reachable/);

  await expect(page.locator('link[rel="manifest"]')).toHaveCount(0);
});
