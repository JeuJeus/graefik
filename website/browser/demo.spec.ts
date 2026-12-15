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
