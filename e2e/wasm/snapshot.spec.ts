import { readFileSync } from "node:fs";

import { expect, type Page, test } from "@playwright/test";

import { cspViolationsOf } from "../browser/csp.ts";
import { unloadedStylesheetsOf } from "../browser/stylesheets.ts";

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

  await expect(page.locator('link[rel="stylesheet"]')).not.toHaveCount(0);
  expect(await unloadedStylesheetsOf(page)).toEqual([]);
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
  expect(await cspViolationsOf(page)).toEqual([]);
});

test("a trace runs in the module on the loaded snapshot", async ({ page }) => {
  await openWithSnapshot(page);

  await page.getByRole("tab", { name: "Trace" }).click();
  await page.locator("#trace-entrypoint").selectOption({ index: 0 });
  await page.locator("#trace-url").fill("https://app.example/api/x");
  await page.getByRole("button", { name: "Trace", exact: true }).click();

  await expect(page.locator("#trace-result .hop")).toHaveCount(1);
});

// Each host and path is matched by one router only.
const routerOf = (name: string, rule: string): object => ({ name: `${name}@file`, provider: "file", using: ["web"], rule, service: "app@file", status: "enabled" });
const disjoint = JSON.stringify({
  publicEntrypoints: ["web"],
  entrypoints: [{ name: "web", address: ":80" }],
  routers: [
    routerOf("plain", "Host(`plain.example`)"),
    routerOf("api", "Host(`api.example`) && (PathPrefix(`/v1`) || PathPrefix(`/v2`))"),
    { ...routerOf("secure", "Host(`secure.example`)"), tls: {} },
  ],
  services: [{ name: "app@file", status: "enabled", loadBalancer: { servers: [{ url: "http://10.0.0.1:80" }] } }],
});

// The trace of the URL passes the router right after the entrypoint.
const expectTracedTo = async (page: Page, url: string, router: string): Promise<void> => {
  const button = page.getByRole("button", { name: "Trace", exact: true });
  await page.locator("#trace-url").fill(url);
  await button.click();
  await expect(button, "the trace has finished, not only the one before").toBeEnabled();
  await expect(page.locator("#trace-result .step").nth(1), url).toHaveText(router);
};

test("where nothing else matches, tracing a suggested URL reaches the router it came from", async ({ page }) => {
  await openWithSnapshot(page, disjoint);
  await page.getByRole("tab", { name: "Trace" }).click();
  const routerOfURL = [
    ["http://api.example/v1", "api@file"],
    ["http://api.example/v2", "api@file"],
    ["http://plain.example/", "plain@file"],
    ["https://secure.example/", "secure@file"],
  ] as const;
  await page.getByRole("combobox", { name: "URL" }).click();
  await expect(page.getByRole("listbox", { name: /^Known URLs/ }).getByRole("option")).toHaveText(routerOfURL.map(([url]) => url));

  await routerOfURL.reduce((traced: Promise<void>, [url, router]) => traced.then(() => expectTracedTo(page, url, router)), Promise.resolve());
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

const snapshotDialog = (page: Page) => page.getByRole("dialog", { name: /snapshot/i });

test("Escape closes the snapshot dialog and leaves the selection behind it", async ({ page }) => {
  await openWithSnapshot(page);
  await page.locator("#hosts .host-card h3 button").first().click();
  await page.getByRole("button", { name: "Snapshot" }).click();

  await page.keyboard.press("Escape");

  await expect(snapshotDialog(page)).toBeHidden();
  await expect(page.locator('#hosts [aria-current="true"]')).toHaveCount(1);
});

test("while the snapshot dialog is open, the shortcuts do nothing", async ({ page }) => {
  await openWithSnapshot(page);
  const theme = page.getByRole("button", { name: /^Theme: / });
  const themeBefore = await theme.getAttribute("title");
  await page.getByRole("button", { name: "Snapshot" }).click();
  await page.locator("#snapshot-close").focus();

  await page.keyboard.press("d");
  await page.keyboard.press("?");

  await expect(theme).toHaveAttribute("title", themeBefore ?? "");
  await expect(page.locator("#help-dialog")).not.toBeVisible();
  await expect(snapshotDialog(page)).toBeVisible();
});
