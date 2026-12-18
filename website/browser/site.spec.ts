import { expect, type Locator, type Page, test } from "@playwright/test";

const sitePages = ["/", "/imprint-privacy-policy.html"] as const;

const toggleOf = (page: Page): Locator => page.locator("#theme-toggle");
const rootOf = (page: Page): Locator => page.locator("html");

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("hides the theme toggle, which could not work", async ({ page }) => {
    await page.goto("/");

    await expect(toggleOf(page)).toBeHidden();
  });
});

test("follows the system's theme until the visitor chooses one", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");

  await expect(toggleOf(page)).toHaveAttribute("aria-pressed", "true");
  await expect(rootOf(page)).not.toHaveAttribute("data-theme");
});

test("the toggle switches the theme and announces its state", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  await expect(toggleOf(page)).toHaveAttribute("aria-pressed", "false");

  await toggleOf(page).press("Space");

  await expect(rootOf(page)).toHaveAttribute("data-theme", "dark");
  await expect(toggleOf(page)).toHaveAttribute("aria-pressed", "true");
});

test("remembers the chosen theme on reload and on the other page", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  await toggleOf(page).click();

  await page.goto("/imprint-privacy-policy.html");

  await expect(rootOf(page)).toHaveAttribute("data-theme", "dark");
  await expect(toggleOf(page)).toHaveAttribute("aria-pressed", "true");
});

// Only the exact words light and dark count; anything else another script
// left in the storage falls back to the system's theme.
test("ignores a stored theme it does not know", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("graefik-theme", "<img src=x>");
  });
  await page.goto("/");

  await expect(rootOf(page)).not.toHaveAttribute("data-theme");
});

sitePages.forEach((path) => {
  // The CSP allows the inline script by its hash only: a changed script or
  // anything injected shows up as a violation in the console.
  test(`${path} runs without console errors or CSP violations`, async ({ page }) => {
    await page.goto(path);
    await expect(toggleOf(page)).toBeVisible();

    const errors = (await page.consoleMessages()).filter((message) => message.type() === "error").map((message) => message.text());
    expect(errors).toEqual([]);
  });

  test(`${path} fits a phone screen without sideways scrolling`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(path);

    const scrollsSideways = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(scrollsSideways).toBe(false);
  });
});

// The nav links that look current: drawn in the text colour instead of muted.
const currentNavLinks = (page: Page): Promise<readonly string[]> =>
  page.evaluate(() => {
    const ink = getComputedStyle(document.body).color;
    return [...document.querySelectorAll<HTMLAnchorElement>(".site-header nav a[href^='#']")]
      .filter((link) => getComputedStyle(link).color === ink)
      .map((link) => link.getAttribute("href") ?? "");
  });

([
  ["/", "#demo"],
  ["/", "#tabs"],
  ["/", "#start"],
  ["/", "#security"],
  ["/imprint-privacy-policy.html", "#imprint"],
  ["/imprint-privacy-policy.html", "#privacy-policy"],
] as const).forEach(([path, section]) => {
  test(`${path} highlights the ${section} link while that section is in the middle of the screen`, async ({ page }) => {
    await page.goto(path);
    await page.locator(section).evaluate((element) => {
      element.scrollIntoView({ block: "center", behavior: "instant" });
    });

    await expect.poll(() => currentNavLinks(page)).toEqual([section]);
  });
});

test("highlights no nav link above the first section", async ({ page }) => {
  await page.goto("/");

  await expect.poll(() => currentNavLinks(page)).toEqual([]);
});

// The tablet and phone screenshots stand side by side at the same height,
// whatever their proportions, as long as there is room for both.
// Runs in the page, so it may only use what the browser has.
const imageBoxes = (images: readonly Element[]): readonly { readonly top: number; readonly height: number }[] =>
  images.map((image) => ({ top: Math.round(image.getBoundingClientRect().top), height: Math.round(image.getBoundingClientRect().height) }));

const spread = (values: readonly number[]): number => Math.max(...values) - Math.min(...values);

test("the tablet and phone screenshots are equally tall, side by side", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");

  const boxes = await page.locator(".devices img:visible").evaluateAll(imageBoxes);
  expect(boxes).toHaveLength(2);
  expect(spread(boxes.map((box) => box.height))).toBeLessThanOrEqual(1);
  expect(spread(boxes.map((box) => box.top))).toBeLessThanOrEqual(1);
});

// The outline matches the navigation: Features holds the three questions,
// their cards and the screenshots; the demo has a heading for screen readers.
test("the start page's headings follow the navigation", async ({ page }) => {
  await page.goto("/");

  const features = page.locator("section#tabs");
  await expect(features.getByRole("heading", { level: 2 })).toHaveText("Features");
  await expect(features.getByRole("heading", { level: 3, name: /^Three questions/ })).toBeVisible();
  await expect(features.getByRole("heading", { level: 4 })).toHaveText([/Exposure/, /Lanes/, /Trace/]);
  await expect(features.getByRole("heading", { level: 3, name: "Screenshots" })).toHaveClass(/visually-hidden/);
  await expect(features.locator(".devices")).toHaveCount(1);
  await expect(page.locator("#demo").getByRole("heading", { level: 2, name: "Live demo" })).toHaveClass(/visually-hidden/);
});

// Each screenshot is on the page in both themes; the one that matches the
// theme shows: the system's until the visitor toggles, then the visitor's.
const shownLanesScreenshot = (page: Page): Locator => page.locator(".showcase .shot").first().locator("img:visible");

test("the screenshots follow the system's theme", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");

  await expect(shownLanesScreenshot(page)).toHaveAttribute("src", "img/desktop-darkmode-lanes.webp");
});

test("the toggle switches the screenshots to the other theme", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  await expect(shownLanesScreenshot(page)).toHaveAttribute("src", "img/desktop-lightmode-lanes.webp");

  await toggleOf(page).click();

  await expect(shownLanesScreenshot(page)).toHaveAttribute("src", "img/desktop-darkmode-lanes.webp");
});
