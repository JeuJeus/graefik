import assert from "node:assert/strict";
import { test } from "node:test";

import { copyrightYears } from "./copyright.ts";

test("the copyright runs from the first year of publication to the current one", () => {
  assert.equal(copyrightYears(2026, 2027), "2026–2027");
  assert.equal(copyrightYears(2026, 2031), "2026–2031");
});

test("in the first year the copyright names that year alone", () => {
  assert.equal(copyrightYears(2026, 2026), "2026");
});

// A clock set to the past must not yield a range that runs backwards.
test("a current year before the first is the first year alone", () => {
  assert.equal(copyrightYears(2026, 2020), "2026");
});
