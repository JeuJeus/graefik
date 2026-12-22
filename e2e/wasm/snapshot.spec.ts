import { readFileSync } from "node:fs";

import { expect, type Page, test } from "@playwright/test";

// The snapshot of the parity tests: a router of priority MaxInt64−1 and one
// named like an <img onerror> element.
const snapshotText = readFileSync("internal/browser/testdata/snapshot.json", "utf8");

const loadSnapshot = async (page: Page, text: string): Promise<void> => {
  await page.getByRole("button", { name: "Snapshot" }).click();
  await page.locator("#snapshot-text").fill(text);
  await page.getByRole("button", { name: "Load snapshot" }).click();
};

const openWithSnapshot = async (page: Page, text = snapshotText): Promise<void> => {
  await page.goto("/");
  await loadSnapshot(page, text);
  await expect(page.locator("#status")).toHaveText(/hosts? reachable from the internet/);
};

test("a pasted snapshot is drawn without any network request", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Snapshot" })).toBeVisible();
  const requestsBefore = (await page.requests()).length;

  await loadSnapshot(page, snapshotText);

  await expect(page.locator("#graph g.node").first()).toBeVisible();
  expect((await page.requests()).length).toBe(requestsBefore);
});

// The styles are split by area: a stylesheet the server or the build forgets
// would leave its part of the page unstyled without any error.
test("loads every stylesheet the page links", async ({ page }) => {
  await openWithSnapshot(page);

  const stylesheets = page.locator('link[rel="stylesheet"]');
  await expect(stylesheets).not.toHaveCount(0);
  expect(await stylesheets.evaluateAll((links) => links.filter((link) => ((link as HTMLLinkElement).sheet?.cssRules.length ?? 0) === 0).map((link) => link.getAttribute("href")))).toEqual([]);
});

test("a priority of MaxInt64−1 reaches the Lanes tab exactly", async ({ page }) => {
  await openWithSnapshot(page, snapshotText.replace('"priority": 40', '"priority": 9223372036854775806'));

  await page.getByRole("tab", { name: "Lanes" }).click();

  const priority = page.locator("#pane-lanes .priority").first();
  await expect(priority.locator(".sr-only")).toHaveText("Priority 9223372036854775806");
  await expect(priority.locator("[aria-hidden]")).toHaveText("2⁶³−2");
});

test("a hostile router name is text, with no markup and no CSP violation", async ({ page }) => {
  await openWithSnapshot(page);

  await expect(page.locator("img")).toHaveCount(0);
  await expect(page.locator("#findings")).toContainText("<img src=x onerror=alert(1)>");
  const violations = (await page.consoleMessages()).map((m) => m.text()).filter((text) => text.includes("Content Security Policy"));
  expect(violations).toEqual([]);
});

test("a trace runs in the module on the loaded snapshot", async ({ page }) => {
  await openWithSnapshot(page);

  await page.getByRole("tab", { name: "Trace" }).click();
  await page.locator("#trace-entrypoint").selectOption({ index: 0 });
  await page.locator("#trace-url").fill("https://app.example/api/x");
  await page.getByRole("button", { name: "Trace", exact: true }).click();

  await expect(page.locator("#trace-result .hop")).toHaveCount(1);
});

test("a snapshot file is loaded as well", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Snapshot" }).click();

  await page.locator("#snapshot-file").setInputFiles({ name: "snapshot.json", mimeType: "application/json", buffer: Buffer.from(snapshotText) });

  await expect(page.locator("#status")).toHaveText(/hosts? reachable from the internet/);
});

test("a snapshot that does not parse says so and keeps nothing of the input", async ({ page }) => {
  await page.goto("/");

  await loadSnapshot(page, "<b>not json</b>");

  await expect(page.locator("#status")).toHaveText("Routing data unavailable");
  await expect(page.locator("b")).toHaveCount(0);
});

test("a page with a sample shows it at once, without any snapshot loaded", async ({ page }) => {
  await page.goto("/with-sample");

  await expect(page.locator("#status")).toHaveText(/hosts? reachable from the internet/);
  await expect(page.locator("#graph g.node").first()).toBeVisible();
});

test("a sample the page cannot fetch is reported with its status, not handed to the module", async ({ page }) => {
  await page.goto("/with-missing-sample");

  await expect(page.locator("#status")).toHaveText("Routing data unavailable");
  const warnings = (await page.consoleMessages()).map((message) => message.text());
  expect(warnings.some((text) => text.includes("HTTP 404"))).toBe(true);
});
