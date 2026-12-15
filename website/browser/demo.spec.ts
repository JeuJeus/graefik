import { expect, test } from "@playwright/test";

test("the demo shows its sample at once, labelled as a demo, with a link to the repository", async ({ page }) => {
  await page.goto("/demo.html");

  await expect(page.locator("#status")).toHaveText(/hosts? reachable from the internet/);
  const bar = page.getByRole("region", { name: "About this demo" });
  await expect(bar).toContainText("Demo");
  const repository = bar.getByRole("link", { name: /GitHub/ });
  await expect(repository).toHaveAttribute("href", "https://github.com/JeuJeus/graefik");
  // In the start page's frame a same-frame navigation would be blocked by its policy.
  await expect(repository).toHaveAttribute("target", "_blank");
});

test("the demo bar says it is the full application on stub data, in WebAssembly", async ({ page }) => {
  await page.goto("/demo.html");

  const caption = page.getByRole("region", { name: "About this demo" });
  await expect(caption).toContainText("full Graefik application");
  await expect(caption).toContainText("WebAssembly");
  await expect(caption).toContainText("stub");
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

    await expect(page.locator(".hero-shot img")).toBeVisible();
    await expect(page.locator("iframe")).toHaveCount(0);
  });
});

test("the embedded demo leaves the wheel to the page until it is clicked", async ({ page }) => {
  await page.goto("/");
  const cover = page.getByRole("button", { name: "Click to use the live demo" });
  await expect(cover).toBeVisible();

  await cover.hover();
  await page.mouse.wheel(0, 600);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);

  await cover.click();
  await expect(cover).toHaveCount(0);
});

test("the start page says the demo is the real application, and where to open it full screen", async ({ page }) => {
  await page.goto("/");

  await expect(page.locator(".eyebrow")).toContainText("try it live");
  const tryIt = page.locator(".hero .actions").getByRole("link", { name: "Try the live demo" });
  await expect(tryIt).toHaveAttribute("href", "demo.html");
  await expect(tryIt).toHaveAttribute("target", "_blank");
  await expect(page.getByRole("navigation", { name: "Sections" }).getByRole("link", { name: "Demo" })).toHaveAttribute("href", "demo.html");
  const caption = page.locator(".hero-shot figcaption");
  await expect(caption).toContainText(/the real Graefik/i);
  await expect(caption).toContainText("WebAssembly");
  await expect(caption.getByRole("link", { name: /Open the live demo/ })).toHaveAttribute("href", "demo.html");
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the start page keeps the screenshot and offers the demo full screen", async ({ page }) => {
    await page.goto("/");

    await expect(page.locator(".hero-shot img")).toBeVisible();
    await expect(page.locator("iframe")).toHaveCount(0);
    await expect(page.locator(".hero-shot figcaption").getByRole("link", { name: /Open the live demo/ })).toBeVisible();
  });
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
  await page.getByRole("button", { name: "Click to use the live demo" }).click();

  await demo.getByRole("button", { name: "Theme: system" }).click(); // system → light
  await demo.getByRole("button", { name: "Theme: light" }).click(); // light → dark

  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator("#theme-toggle")).toHaveAttribute("aria-pressed", "true");
});
