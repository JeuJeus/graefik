import assert from "node:assert/strict";
import { test } from "node:test";

import { markedParts, movedActive, narrowed } from "./combobox.ts";

const urls = ["http://app.example/", "http://app.example/api", "https://Other.example/"];

test("typing narrows the suggestions to those containing it, case ignored", () => {
  assert.deepEqual(narrowed(urls, "APP.example/a"), ["http://app.example/api"]);
  assert.deepEqual(narrowed(urls, "other"), ["https://Other.example/"]);
});

test("an empty field keeps every suggestion", () => {
  assert.deepEqual(narrowed(urls, ""), urls);
});

test("a suggestion is split around the first part that matches what was typed", () => {
  assert.deepEqual(markedParts("http://app.example/app", "APP"), { before: "http://", match: "app", after: ".example/app" });
});

test("a suggestion with nothing typed, or nothing matching, has no marked part", () => {
  assert.deepEqual(markedParts("http://app.example/", ""), { before: "http://app.example/", match: "", after: "" });
  assert.deepEqual(markedParts("http://app.example/", "zzz"), { before: "http://app.example/", match: "", after: "" });
});

test("Down moves to the next suggestion and from the last back to the first", () => {
  assert.deepEqual([movedActive(undefined, 3, "ArrowDown"), movedActive(0, 3, "ArrowDown"), movedActive(2, 3, "ArrowDown")], [0, 1, 0]);
});

test("Up moves to the one before and from the first, or from none, to the last", () => {
  assert.deepEqual([movedActive(2, 3, "ArrowUp"), movedActive(0, 3, "ArrowUp"), movedActive(undefined, 3, "ArrowUp")], [1, 2, 2]);
});

test("Home and End are left to the field, to move its cursor", () => {
  assert.deepEqual([movedActive(1, 3, "Home"), movedActive(1, 3, "End")], [undefined, undefined]);
});

test("a suggestion that lowercasing changes the length of has no marked part, rather than a wrong one", () => {
  assert.deepEqual(markedParts("http://x.example/İstanbul", "stan"), { before: "http://x.example/İstanbul", match: "", after: "" });
});

test("with no suggestions, or another key, nothing is active", () => {
  assert.deepEqual([movedActive(undefined, 0, "ArrowDown"), movedActive(1, 3, "a")], [undefined, undefined]);
});
