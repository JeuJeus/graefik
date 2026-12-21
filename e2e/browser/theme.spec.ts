import { expect, test } from "./coverage.ts";
import { chooseTheme, expectLoaded, isDark, openLoaded, themeButton } from "./app.ts";

// Where the label is hidden, the hover shows what the button does and which theme it is on.
test("the theme button's title follows the theme", async ({ page }) => {
  await openLoaded(page);

  await chooseTheme(page, "Theme: light");

  await expect(themeButton(page)).toHaveAttribute("title", "Theme: light");
});

test("the theme button cycles system, light, dark and the page follows", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await openLoaded(page);

  expect(await chooseTheme(page, "Theme: light")).toBe(false);
  expect(await chooseTheme(page, "Theme: dark")).toBe(true);
  expect(await chooseTheme(page, "Theme: system")).toBe(false);
});

test("a light theme stays light on a dark system", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await openLoaded(page);
  expect(await isDark(page), "the system's dark").toBe(true);

  await themeButton(page).click();

  await expect(themeButton(page)).toHaveText("Theme: light");
  expect(await isDark(page)).toBe(false);
});

// A browser may refuse the page its storage: the theme still changes, only it isn't kept.
test("with storage refused the theme button still works, without errors", async ({ page }) => {
  // Settles when the page throws, or with undefined once it closes without having thrown.
  const thrown = page.waitForEvent("pageerror").then(
    (error) => error.message,
    () => undefined,
  );
  await page.addInitScript({ content: refusedStorage });
  await openLoaded(page);

  await themeButton(page).click();

  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.close();
  expect(await thrown).toBeUndefined();
});

const refusedStorage = `Object.defineProperty(window, "localStorage", {
  get() { throw new DOMException("storage refused", "SecurityError"); },
});`;

test("d chooses the next theme, as its button does", async ({ page }) => {
  await openLoaded(page);

  await page.keyboard.press("d");

  await expect(themeButton(page)).toHaveText("Theme: light");
});

test("a chosen theme is kept across a reload, the button naming it", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await openLoaded(page);
  await chooseTheme(page, "Theme: light");
  await chooseTheme(page, "Theme: dark");

  await page.reload();
  await expectLoaded(page);

  await expect(themeButton(page)).toHaveText("Theme: dark");
  expect(await isDark(page)).toBe(true);
});

// Before the app's module runs (it runs after the first paint), so a page
// never flashes the system's theme first: without the module at all here.
test("a chosen theme applies before the app runs", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await openLoaded(page);
  await chooseTheme(page, "Theme: light");
  await chooseTheme(page, "Theme: dark");
  await page.route("**/ui/dist/shell/app.js", (route) => route.abort());

  await page.reload();

  expect(await isDark(page)).toBe(true);
});
