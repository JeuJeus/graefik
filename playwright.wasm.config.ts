// Browser tests of the UI reading from the WebAssembly module instead of the
// server (npm run test:wasm): no Traefik, no Go server, only the built UI and
// module served as e2e/wasm/server.mjs does.
import { defineConfig, devices } from "@playwright/test";

const port = 4174;

export default defineConfig({
  testDir: "e2e/wasm",
  forbidOnly: true,
  fullyParallel: true,
  reporter: "list",
  use: { baseURL: `http://127.0.0.1:${String(port)}`, trace: "retain-on-failure" },
  projects: [
    { name: "chromium", use: devices["Desktop Chrome"] },
    { name: "firefox", use: devices["Desktop Firefox"] },
  ],
  webServer: {
    command: "npm run build && scripts/build-wasm.sh _wasm && node e2e/wasm/server.mjs",
    url: `http://127.0.0.1:${String(port)}/`,
    reuseExistingServer: false,
    // The module builds in the TinyGo image: a cold run pulls it first.
    timeout: 300_000,
  },
});
