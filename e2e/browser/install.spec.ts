import { expect, test } from "@playwright/test";

import { openApp } from "./open.ts";

// Chromium's own installability check, over the DevTools protocol: it offers
// "Install" only when this list is empty.
test("Chromium finds the manifest valid and nothing that keeps Graefik from being installed", async ({ page }) => {
  await openApp(page, "/");
  const session = await page.context().newCDPSession(page);

  const { installabilityErrors } = await session.send("Page.getInstallabilityErrors");
  const manifest = await session.send("Page.getAppManifest");

  expect(manifest.errors).toEqual([]);
  expect(installabilityErrors).toEqual([]);
});

// The issue's promise: installing adds no service worker, so nothing about the
// routing is cached in the browser.
test("the page registers no service worker", async ({ page }) => {
  await openApp(page, "/");

  const registrations = await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length);

  expect(registrations).toBe(0);
});
