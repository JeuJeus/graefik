import assert from "node:assert/strict";
import { test } from "node:test";

import { versionLabel } from "./version.ts";

test("a release version links to its release notes", () => {
  assert.deepEqual(versionLabel("v1.2.3"), { text: "v1.2.3", releaseNotes: "https://github.com/JeuJeus/graefik/releases/tag/v1.2.3" });
  assert.deepEqual(versionLabel("v1.2.3-rc.1"), { text: "v1.2.3-rc.1", releaseNotes: "https://github.com/JeuJeus/graefik/releases/tag/v1.2.3-rc.1" });
});
