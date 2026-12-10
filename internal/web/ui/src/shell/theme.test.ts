import assert from "node:assert/strict";
import { test } from "node:test";

import { themeAfter, themeLabel, themeOf } from "./theme.ts";

test("the theme cycles system, light, dark and back to system", () => {
  assert.deepEqual([themeAfter("system"), themeAfter("light"), themeAfter("dark")], ["light", "dark", "system"]);
});

test("the theme button says which theme is chosen", () => {
  assert.equal(themeLabel("dark"), "Theme: dark");
});

// The stored value is the browser's to change: only an exact known theme counts.
test("a stored theme other than light or dark means the system's", () => {
  assert.deepEqual([themeOf("light"), themeOf("dark")], ["light", "dark"]);
  assert.deepEqual([themeOf(null), themeOf(""), themeOf("Dark"), themeOf("system"), themeOf("<b>")], ["system", "system", "system", "system", "system"]);
});
