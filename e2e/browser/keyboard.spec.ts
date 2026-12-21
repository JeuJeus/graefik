import type { Locator } from "@playwright/test";
import { expect, test } from "./coverage.ts";
import { expectNothingSelected, expectSelected, hostCard, hostName, openWith, openWithAppSelected, search, themeButton } from "./app.ts";
import { twoHosts, withWarning } from "./graphs.ts";

test("/ focuses the search, Escape clears it and the selection", async ({ page }) => {
  await openWithAppSelected(page);

  await page.keyboard.press("/");
  await page.keyboard.type("other");
  await expect(search(page)).toHaveValue("other");
  await page.keyboard.press("Escape");

  await expect(search(page)).toHaveValue("");
  await expect(search(page)).not.toBeFocused();
  await expect(hostCard(page, "app.example")).toBeVisible();
  await expectNothingSelected(page);
});

test("1, 2 and 3 switch the tabs; on Trace, / focuses the URL", async ({ page }) => {
  await openWith(page, twoHosts);
  const tab = (name: string): Locator => page.getByRole("tab", { name });

  await page.keyboard.press("2");
  await expect(tab("Lanes")).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("3");
  await expect(tab("Trace")).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("/");
  await expect(page.getByRole("textbox", { name: "URL" })).toBeFocused();
  await page.keyboard.press("Escape");
  await page.keyboard.press("1");
  await expect(tab("Exposure")).toHaveAttribute("aria-selected", "true");
});

test("the header controls name their keys for assistive technology", async ({ page }) => {
  await openWith(page, twoHosts);

  await expect(search(page)).toHaveAttribute("aria-keyshortcuts", "/");
  await expect(page.getByRole("button", { name: "At-risk hosts only" })).toHaveAttribute("aria-keyshortcuts", "a");
  await expect(page.locator("#refresh")).toHaveAttribute("aria-keyshortcuts", "r");
  await expect(themeButton(page)).toHaveAttribute("aria-keyshortcuts", "d");
});

test("a toggles at-risk hosts only and r reloads, as their buttons do", async ({ page }) => {
  await openWith(page, withWarning);

  await page.keyboard.press("a");
  await expect(page.getByRole("button", { name: "At-risk hosts only" })).toHaveAttribute("aria-pressed", "true");
  await expect(hostCard(page, "other.example")).toBeHidden();

  const reload = page.waitForRequest("**/api/graph", { timeout: 5000 });
  await page.keyboard.press("r");
  await reload;
});

test("j and k select the next and previous host shown, focusing its card", async ({ page }) => {
  await openWith(page, twoHosts);

  await page.keyboard.press("j");
  await expect(hostName(page, "app.example")).toBeFocused();
  await expectSelected(page, "app", "other");
  await page.keyboard.press("j");
  await expect(hostCard(page, "other.example")).toHaveAttribute("aria-current", "true");
  await page.keyboard.press("k");
  await expect(hostName(page, "app.example")).toBeFocused();
  await expect(hostCard(page, "app.example")).toHaveAttribute("aria-current", "true");
});

test("j skips the hosts the search hides", async ({ page }) => {
  await openWith(page, twoHosts);
  await search(page).fill("other");
  await search(page).blur();

  await page.keyboard.press("j");

  await expect(hostName(page, "other.example")).toBeFocused();
});
