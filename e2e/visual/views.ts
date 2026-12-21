// The views the screenshots compare and how to get to each, and the devices
// and themes they are taken in.
import type { Page } from "@playwright/test";

type Device = {
  readonly name: string;
  readonly viewport: { readonly width: number; readonly height: number };
  readonly hasTouch: boolean;
  readonly isMobile: boolean;
};

const devices: readonly Device[] = [
  { name: "desktop", viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false },
  { name: "tablet", viewport: { width: 1133, height: 744 }, hasTouch: true, isMobile: true },
  { name: "phone", viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
];

const themes = ["light", "dark"] as const;

export const looks = devices.flatMap(({ name, ...device }) => themes.map((colorScheme) => ({ name: `${name}-${colorScheme}`, use: { ...device, colorScheme } })));

// On a phone the panel is a sheet that has to be pulled up; elsewhere it has no handle.
const expandSheet = async (page: Page): Promise<void> => {
  const handle = page.locator(".sheet-handle");
  await ((await handle.isVisible()) ? handle.click() : Promise.resolve());
};

const openTab = async (page: Page, name: string): Promise<void> => {
  await expandSheet(page);
  await page.getByRole("tab", { name }).click();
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
  { view: "selected", part: "body", show: (page) => page.locator("#hosts").getByRole("button", { name: "twinpines.localhost", exact: true }).click() },
  { view: "trace", part: "#panel", show: trace },
];
