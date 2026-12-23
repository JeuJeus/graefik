// Browser tests run against the app started by the Go e2e test
// (go test -tags e2e ./e2e/...), which passes its URL in GRAEFIK_E2E_APP_URL.
import { defineConfig, devices } from "@playwright/test";

// Without it every test would fail on a relative URL; say why up front instead.
const appURL = process.env.GRAEFIK_E2E_APP_URL ?? "";
if (appURL === "") {
  throw new Error("GRAEFIK_E2E_APP_URL is not set: run the browser tests via go test -tags e2e ./e2e/...");
}

export default defineConfig({
  testDir: "e2e/browser",
  forbidOnly: true,
  // Each test opens its own page against the shared, read-only app and
  // Traefik, so the tests within a spec file need not wait for each other either.
  fullyParallel: true,
  reporter: "list",
  use: { baseURL: appURL, trace: "retain-on-failure" },
  projects: [
    { name: "chromium", use: devices["Desktop Chrome"] },
    { name: "firefox", use: devices["Desktop Firefox"] },
  ],
});
