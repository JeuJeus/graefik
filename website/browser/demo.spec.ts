import { expect, test } from "@playwright/test";

test("the demo shows its sample at once, labelled as a demo, with a link to the repository", async ({ page }) => {
  await page.goto("/demo.html");

  await expect(page.locator("#status")).toHaveText(/hosts? reachable from the internet/);
  const bar = page.getByRole("region", { name: "About this demo" });
  await expect(bar).toContainText("Demo");
  await expect(bar.getByRole("link", { name: /GitHub/ })).toHaveAttribute("href", "https://github.com/JeuJeus/graefik");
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
