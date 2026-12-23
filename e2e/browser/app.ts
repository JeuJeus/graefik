// What the specs share to drive the page: opening it with a graph, finding its
// parts, and the selections and traces several areas use.
import type { Locator, Page } from "@playwright/test";
import type { GraphJSON } from "../../internal/web/ui/src/model/graph.ts";
import { expect } from "./coverage.ts";
import { twoHosts } from "./graphs.ts";
import { opacityOf, paletteColourOf } from "./measure.ts";
import { openApp } from "./open.ts";

// A phone or tablet. Firefox emulates no mobile browser (Playwright hangs
// resizing its page with isMobile), but touch alone already makes it a device
// without hover, which is what the page goes by.
export const touchScreen = {
  hasTouch: true,
  isMobile: async ({ browserName }: { readonly browserName: string }, use: (isMobile: boolean) => Promise<void>): Promise<void> => {
    await use(browserName !== "firefox");
  },
};

// A load has finished well: Reload is back and the status is neither empty,
// loading nor the failure, whatever summary it shows.
export const expectLoaded = async (page: Page): Promise<void> => {
  await expect(page.locator("#refresh")).toBeEnabled();
  await expect(page.locator("#status")).not.toHaveText(/^(|Loading…|Routing data unavailable)$/);
};

export const openLoaded = async (page: Page): Promise<void> => {
  await openApp(page, "/");
  await expectLoaded(page);
};

export const refreshGraph = async (page: Page): Promise<void> => {
  await page.locator("#refresh").click();
  await expectLoaded(page);
};

export const drawing = (page: Page): Locator => page.locator("#graph svg");

export const nodesOf = (page: Page, kind = "node"): Locator => page.locator(`#graph g.${kind}`);

export const openWith = async (page: Page, graph: GraphJSON): Promise<void> => {
  await page.route("**/api/graph", (route) => route.fulfill({ json: graph }));
  await openLoaded(page);
};

export const row = (page: Page, name: string): Locator => nodesOf(page, "router").filter({ hasText: `${name}.example` });

export const hostCard = (page: Page, host: string): Locator => page.locator("#hosts .host-card").filter({ hasText: host });

export const expectSelected = async (page: Page, name: string, other: string): Promise<void> => {
  await expect(row(page, name)).toHaveClass(/\blit\b/);
  await expect(nodesOf(page, "entrypoint")).toHaveClass(/\blit\b/);
  await expect(row(page, other)).not.toHaveClass(/\blit\b/);
  expect(await opacityOf(row(page, other)), "the rest dimmed").toBeLessThan(1);
};

// Selected for good, ready for a test of what clears it.
export const openWithAppSelected = async (page: Page): Promise<void> => {
  await openWith(page, twoHosts);
  await row(page, "app").click();
  await expectSelected(page, "app", "other");
};

export const expectNothingSelected = async (page: Page): Promise<void> => {
  await expect(page.locator("#graph .lit")).toHaveCount(0);
  await expect(page.locator('#hosts [aria-current="true"]')).toHaveCount(0);
};

export const search = (page: Page): Locator => page.getByRole("searchbox", { name: "Filter hosts" });

export const hostName = (page: Page, host: string): Locator => hostCard(page, host).getByRole("button", { name: host, exact: true });

export const sectionBar = (page: Page): Locator => page.getByRole("navigation", { name: "Exposure sections" });

export const dangerOf = (page: Page): Promise<string> => paletteColourOf(page, "--danger");

export const traceOn = async (page: Page, entryPoint: string, url: string): Promise<void> => {
  await page.getByRole("tab", { name: "Trace" }).click();
  await page.getByLabel("Entrypoint").selectOption({ label: entryPoint });
  await page.getByLabel("URL").fill(url);
  await page.getByRole("button", { name: "Trace", exact: true }).click();
};

export const chipMeanings: readonly (readonly [string, string])[] = [
  ["allow", "IP allow-list"],
  ["ban", "Ban list"],
  ["login", "Login (forward or basic auth)"],
  ["redirect", "Redirect"],
  ["missing", "Middleware Traefik doesn't have"],
  ["no login", "No login on this way in"],
  ["no login", "No login, reachable from the Internet"],
  ["twice", "Runs twice (entrypoint and router)"],
  ["ep", "Set on the entrypoint: applies to every router on it"],
];

export const themeButton = (page: Page): Locator => page.getByRole("button", { name: /^Theme: / });

// Dark when the page's ground is closer to black than to white.
export const isDark = (page: Page): Promise<boolean> =>
  page.locator("body").evaluate((body) => {
    const [red = 0, green = 0, blue = 0] = (getComputedStyle(body).backgroundColor.match(/[\d.]+/g) ?? []).map(Number);
    return red + green + blue < (3 * 255) / 2;
  });

// Clicks the theme button once, to the theme it names; whether the page is dark then.
export const chooseTheme = async (page: Page, label: string): Promise<boolean> => {
  await themeButton(page).click();
  await expect(themeButton(page)).toHaveText(label);
  return isDark(page);
};
