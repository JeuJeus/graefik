// Browser tests of the project website (npm run test:website): the site is
// assembled as the pages workflow deploys it and served statically.
import { defineConfig, devices } from "@playwright/test";

const port = 4173;

export default defineConfig({
  testDir: "website/browser",
  forbidOnly: true,
  fullyParallel: true,
  reporter: "list",
  // Starting the 7 MB module takes longer than the default 5 s on a loaded CI runner.
  expect: { timeout: 20_000 },
  use: { baseURL: `http://127.0.0.1:${String(port)}`, trace: "retain-on-failure" },
  projects: [
    { name: "chromium", use: devices["Desktop Chrome"] },
    { name: "firefox", use: devices["Desktop Firefox"] },
  ],
  webServer: {
    command: `npm run build && scripts/build-website.sh _site && python3 -m http.server ${String(port)} --bind 127.0.0.1 --directory _site`,
    url: `http://127.0.0.1:${String(port)}/`,
    reuseExistingServer: false,
    // The module builds in the TinyGo image: a cold run pulls it first.
    timeout: 300_000,
    stderr: "ignore", // python's log of every request
  },
});
