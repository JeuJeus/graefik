import { expect, test } from "@playwright/test";

// With the module there is no server to ask for a version, and the module brings TinyGo's runtime.
test("the About dialog says it is the browser demo and names TinyGo among the third-party software", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Snapshot" })).toBeVisible();

  await page.getByRole("contentinfo").getByRole("button", { name: "About" }).click();

  const about = page.getByRole("dialog", { name: "About Graefik" });
  await expect(about.locator("p").first()).toHaveText("Version: browser demo, built from the latest source");
  await expect(about.locator("#about-notices li")).toHaveText([
    "Go standard library BSD-3-Clause",
    "github.com/samber/lo MIT",
    "golang.org/x/text BSD-3-Clause",
    "TinyGo BSD-3-Clause",
  ]);
});
