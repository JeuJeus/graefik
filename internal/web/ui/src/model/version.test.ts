import assert from "node:assert/strict";
import { test } from "node:test";

import { parseVersionJSON, versionLabel } from "./version.ts";

test("a release version links to its release notes", () => {
  assert.deepEqual(versionLabel("v1.2.3"), { text: "v1.2.3", releaseNotes: "https://github.com/JeuJeus/graefik/releases/tag/v1.2.3" });
  assert.deepEqual(versionLabel("v1.2.3-rc.1"), { text: "v1.2.3-rc.1", releaseNotes: "https://github.com/JeuJeus/graefik/releases/tag/v1.2.3-rc.1" });
});

// The version comes from the server: only an exact release tag goes into a link.
test("dev and anything that is not a release tag are shown as text, never linked", () => {
  const notReleases = ["dev", "1.2.3", "v1.2", "v1.2.3 ", "v1.2.3/../../evil", "v1.2.3?x", "javascript:alert(1)", "v01.2.3", ""];

  assert.deepEqual(
    notReleases.map(versionLabel),
    notReleases.map((text) => ({ text })),
  );
});

test("the version is read from the server's answer, nothing from an answer of another shape", () => {
  assert.equal(parseVersionJSON({ version: "v1.2.3" }), "v1.2.3");
  assert.deepEqual([parseVersionJSON({}), parseVersionJSON({ version: 1 }), parseVersionJSON(null), parseVersionJSON("v1.2.3")], [undefined, undefined, undefined, undefined]);
});

// An empty version would leave "Graefik ," behind: it counts as none.
test("an empty version is no version", () => {
  assert.equal(parseVersionJSON({ version: "" }), undefined);
});
