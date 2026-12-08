// Browser tests run against the app started by the Go e2e test
// (go test -tags e2e ./e2e/...), which passes its URL in TRG_E2E_APP_URL.
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "e2e/browser",
  forbidOnly: true,
  reporter: "list",
  use: { baseURL: process.env.TRG_E2E_APP_URL, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: devices["Desktop Chrome"] }],
});
