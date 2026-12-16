import assert from "node:assert/strict";
import { test } from "node:test";

import { currentSection } from "./sections.ts";

const midway = { findingsTop: 500, barBottom: 100, scrolled: 200, left: 300 };

test("the findings are current once their top reaches the bar, the hosts until then", () => {
  assert.equal(currentSection(midway), "hosts");
  assert.equal(currentSection({ ...midway, findingsTop: 101 }), "findings");
  assert.equal(currentSection({ ...midway, findingsTop: -40 }), "findings");
});

// Few findings can't be scrolled up to the bar: the pane's end shows them.
test("scrolled to the end, the findings are current; a pane that doesn't scroll shows its hosts first", () => {
  assert.equal(currentSection({ ...midway, left: 0 }), "findings");
  assert.equal(currentSection({ ...midway, scrolled: 0, left: 0 }), "hosts");
});
