// The views the screenshots compare and how to get to each, and the devices
// and themes they are taken in.
import type { Page } from "@playwright/test";

import { openSheet } from "../browser/open.ts";
import { touchScreen } from "../browser/touch.ts";

const devices = [
  { name: "desktop", viewport: { width: 1440, height: 900 } },
  { name: "tablet", viewport: { width: 1133, height: 744 }, ...touchScreen },
  { name: "phone", viewport: { width: 390, height: 844 }, ...touchScreen },
] as const;

const themes = ["light", "dark"] as const;

export const looks = devices.flatMap(({ name, ...device }) => themes.map((colorScheme) => ({ name: `${name}-${colorScheme}`, use: { ...device, colorScheme } })));

// On a phone the panel is a sheet that starts hidden: two taps pull it up to full; elsewhere it has no handle.
const expandSheet = async (page: Page): Promise<void> => {
  await openSheet(page);
  await openSheet(page);
};

const openTab = async (page: Page, name: string): Promise<void> => {
  await expandSheet(page);
  await page.getByRole("tab", { name }).click();
};

// From a tablet up the footer has the About button; on a phone the sheet's end does.
const about = async (page: Page): Promise<void> => {
  await expandSheet(page);
  await page.locator(".about-open").filter({ visible: true }).first().click();
};

const trace = async (page: Page): Promise<void> => {
  await openTab(page, "Trace");
  await page.getByLabel("URL").fill("http://twinpines.localhost/admin");
  await page.getByRole("button", { name: "Trace", exact: true }).click();
  await page.locator("#trace-result > *").first().waitFor();
};

// `part` is what changes against the exposure view, which shows the whole page:
// comparing only that keeps the baselines small in git.
type View = { readonly view: string; readonly part: string; readonly show: (page: Page) => Promise<void> };

export const views: readonly View[] = [
  { view: "exposure", part: "body", show: () => Promise.resolve() },
  {
    view: "findings",
    part: "#panel",
    show: async (page) => {
      await expandSheet(page);
      await page.getByRole("button", { name: /^Findings/ }).click();
    },
  },
  { view: "lanes", part: "#panel", show: (page) => openTab(page, "Lanes") },
  { view: "legend", part: "#legend-dialog", show: (page) => page.getByRole("button", { name: "Legend" }).first().click() },
  {
    view: "selected",
    part: "body",
    show: async (page) => {
      await openSheet(page);
      await page.locator("#hosts").getByRole("button", { name: "twinpines.localhost", exact: true }).click();
    },
  },
  { view: "trace", part: "#panel", show: trace },
  { view: "about", part: "#about-dialog", show: about },
];
