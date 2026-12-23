// The browser tests' `test`: when GRAEFIK_E2E_JS_COVERDIR names a directory it
// saves each test's V8 coverage of the UI scripts there, for the TypeScript
// coverage badge (scripts/coverage/typescript.ts). Without it, nothing changes.
// Only Chromium reports V8 coverage; the same scripts run in Firefox add nothing.
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { test as base } from "@playwright/test";

const saveTo = process.env.GRAEFIK_E2E_JS_COVERDIR ?? "";

export const test = base.extend<{ readonly recordCoverage: undefined }>({
  recordCoverage: [
    async ({ page, browserName }, use) => {
      if (saveTo === "" || browserName !== "chromium") {
        await use(undefined);
        return;
      }
      await page.coverage.startJSCoverage({ resetOnNavigation: false });
      await use(undefined);
      // A test that closes its own page leaves nothing to stop; it then adds no coverage, not a failure.
      const scripts = await page.coverage.stopJSCoverage().catch(() => []);
      writeFileSync(join(saveTo, `${randomUUID()}.json`), JSON.stringify(scripts.filter((script) => script.url.includes("/ui/dist/"))));
    },
    { auto: true },
  ],
});

export { expect } from "@playwright/test";
