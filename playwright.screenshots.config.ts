// Takes the screenshots (make screenshots): runs scripts/screenshots/take.spec.ts
// against the app scripts/screenshots.sh started, whose URL it passes in
// GRAEFIK_SCREENSHOT_APP_URL.
import { defineConfig, devices } from "@playwright/test";

const appURL = process.env.GRAEFIK_SCREENSHOT_APP_URL ?? "";
if (appURL === "") {
  throw new Error("GRAEFIK_SCREENSHOT_APP_URL is not set: run make screenshots");
}

export default defineConfig({
  testDir: "scripts/screenshots",
  testMatch: ["take.spec.ts", "markings.spec.ts", "usage.spec.ts"],
  forbidOnly: true,
  reporter: "list",
  use: { baseURL: appURL },
  projects: [{ name: "chromium", use: devices["Desktop Chrome"] }],
});
