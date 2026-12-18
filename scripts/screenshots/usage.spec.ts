// Takes the frames of the usage GIF (make screenshots assembles them with ffmpeg):
// one screenshot per step, so the GIF is the same whenever the app looks the same.
import { readFile, writeFile } from "node:fs/promises";

import { type Locator, type Page, expect, test } from "@playwright/test";

import { openApp } from "../../e2e/browser/open.ts";
import { type UsageFrame, type UsageStep, toFfmpegInputs, toFilterGraph, usageFrames, usageViewport } from "./usage.ts";

const framesDirectory = process.env.GRAEFIK_USAGE_FRAMES_DIR ?? "";
const fadeSeconds = 0.4;
const demoHost = "clocktower.localhost";

const demoCard = (page: Page): Locator => page.locator("#hosts .host-card").filter({ hasText: demoHost });

const inSequence = (count: number, action: () => Promise<void>): Promise<void> =>
  Array.from({ length: count }).reduce<Promise<void>>((previous) => previous.then(action), Promise.resolve());

const toggleTheme = (page: Page, times: number): Promise<void> => inSequence(times, () => page.locator("#theme").click());

// Clearing the selection also reloads: the graph is panned to the selected route and the lists scrolled to it.
const clearSelection = async (page: Page): Promise<void> => {
  await page.keyboard.press("Escape");
  await page.locator("#refresh").click();
  await expect(page.locator("#refresh")).toBeEnabled();
  await page.locator("#panel").evaluate((panel) => {
    panel.querySelectorAll("*").forEach((element) => {
      element.scrollTo(0, 0);
    });
  });
  await expect(page.locator('#hosts .host-card[aria-current="true"]')).toHaveCount(0);
};

const stepActions: Readonly<Record<UsageStep, (page: Page) => Promise<void>>> = {
  overview: () => Promise.resolve(),
  "at-risk-only": async (page) => {
    await page.locator("#at-risk-only").click();
  },
  "router-selected": async (page) => {
    await page.locator("#at-risk-only").click();
    await page.locator("#graph g.router").filter({ hasText: demoHost }).first().click();
  },
  "host-card": async (page) => {
    await demoCard(page).getByRole("heading").getByRole("button").click();
  },
  "trace-result": async (page) => {
    await demoCard(page).getByRole("button", { name: /^Trace / }).first().click();
    await expect(page.locator("#trace-result .hop").first()).toBeVisible();
  },
  "lanes-tab": async (page) => {
    await page.getByRole("tab", { name: "Lanes" }).click();
  },
  "light-theme": async (page) => {
    // The theme cycles system, light, dark: from dark, light is two presses on.
    await toggleTheme(page, 2);
  },
  "selection-cleared": clearSelection,
  "exposure-tab": async (page) => {
    await page.getByRole("tab", { name: "Exposure" }).click();
  },
  "overview-again": async (page) => {
    await toggleTheme(page, 1);
  },
};

// Nothing may hover or keep focus, or the frames would differ by a focus ring.
const settle = async (page: Page): Promise<void> => {
  await page.mouse.move(0, 0);
  await page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur();
    return document.fonts.ready;
  });
};

test("the usage frames", async ({ browser }) => {
  const context = await browser.newContext({ viewport: usageViewport, deviceScaleFactor: 1, reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.addInitScript(() => {
    localStorage.setItem("graefik-theme", "dark");
  });
  await openApp(page, "/");
  await expect(page.locator("#refresh")).toBeEnabled();

  const takeFrame = async (frame: UsageFrame): Promise<void> => {
    await stepActions[frame.step](page);
    await settle(page);
    await page.screenshot({ path: `${framesDirectory}/${frame.fileName}`, animations: "disabled" });
  };
  await usageFrames.reduce<Promise<void>>((previous, frame) => previous.then(() => takeFrame(frame)), Promise.resolve());
  const [first, last] = await Promise.all([usageFrames[0], usageFrames.at(-1)].map((frame) => readFile(`${framesDirectory}/${frame?.fileName ?? ""}`)));
  expect(first?.equals(last ?? Buffer.alloc(0)), "the last frame looks like the first, so the GIF loops without a jump").toBe(true);
  await writeFile(`${framesDirectory}/usage-inputs.txt`, `${toFfmpegInputs(usageFrames, fadeSeconds).join("\n")}\n`);
  await writeFile(`${framesDirectory}/usage-filter.txt`, toFilterGraph(usageFrames, fadeSeconds));

  await context.close();
});
