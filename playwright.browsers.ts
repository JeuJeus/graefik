// The browsers every test config runs in; the screenshots config takes the
// README's images in Chromium alone.
import { devices } from "@playwright/test";

export const browsers = [
  { name: "chromium", use: devices["Desktop Chrome"] },
  { name: "firefox", use: devices["Desktop Firefox"] },
];
