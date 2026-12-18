import assert from "node:assert/strict";
import { test } from "node:test";

import { actionFor, keyLabel } from "./keys.ts";

const plain = { modified: false, typing: false };

test("a key names its action", () => {
  assert.equal(actionFor({ ...plain, key: "j" }), "next");
  assert.equal(actionFor({ ...plain, key: "?" }), "help");
  assert.equal(actionFor({ ...plain, key: "d" }), "theme");
  assert.equal(actionFor({ ...plain, key: "x" }), undefined);
});

test("l names the legend", () => {
  assert.equal(actionFor({ ...plain, key: "l" }), "legend");
});

test("a toggles the at-risk hosts filter; f is no key", () => {
  assert.equal(actionFor({ ...plain, key: "a" }), "atRisk");
  assert.equal(actionFor({ ...plain, key: "f" }), undefined);
});

// Ctrl+A, Alt+1 and the like stay the browser's; typing a "j" types it.
test("a key with Ctrl, Alt or Meta, or typed into a field, does nothing, but Escape works while typing", () => {
  assert.equal(actionFor({ key: "a", modified: true, typing: false }), undefined);
  assert.equal(actionFor({ key: "j", modified: false, typing: true }), undefined);
  assert.equal(actionFor({ key: "Escape", modified: false, typing: true }), "clear");
});

test("the help names Escape as Esc, the other keys as they are", () => {
  assert.deepEqual([keyLabel("Escape"), keyLabel("?")], ["Esc", "?"]);
});
