// The browsers every test config runs in; the screenshots config takes the
// README's images in Chromium alone.
import { devices } from "@playwright/test";

// Firefox's form autofill, starting up right after a field is filled, can swallow
// the press of the next click on a busy machine: the button gets only the release,
// so the trace form is never submitted.
const withoutFormFill = { launchOptions: { firefoxUserPrefs: { "browser.formfill.enable": false } } };

export const browsers = [
  { name: "chromium", use: devices["Desktop Chrome"] },
  { name: "firefox", use: { ...devices["Desktop Firefox"], ...withoutFormFill } },
];
