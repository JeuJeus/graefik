// Compares screenshots of the UI with the baselines in e2e/visual/baselines.
// Run through scripts/test-visual.sh (npm run test:visual): only its pinned
// image draws text as the baselines have it.
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "e2e/visual",
  forbidOnly: true,
  fullyParallel: true,
  reporter: "list",
  // A missing baseline fails instead of being written unseen.
  updateSnapshots: "none",
  // Each browser draws its own pixels, so each has its own baselines.
  snapshotPathTemplate: "{testDir}/baselines/{projectName}/{arg}{ext}",
  expect: {
    // The same browser and fonts draw the same pixels, so every pixel counts;
    // the default threshold of 0.2 would let a slightly changed colour pass.
    toHaveScreenshot: { threshold: 0.02, maxDiffPixels: 0 },
  },
  // Answered from disk by e2e/visual/page.ts; nothing listens there.
  use: { baseURL: "http://graefik.test" },
  projects: [
    { name: "chromium", use: devices["Desktop Chrome"] },
    { name: "firefox", use: devices["Desktop Firefox"] },
  ],
});
