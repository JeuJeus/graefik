import assert from "node:assert/strict";
import { test } from "node:test";

import { costOf, type Link } from "./cost.ts";

const link = (from: number, to: number): Link => ({ from, to });

test("two links that swap their order cross once", () => {
  assert.equal(costOf([[link(0, 10), link(10, 0)]]).crossings, 1);
});

test("links that keep their order, or share an end, do not cross", () => {
  const layer = [link(0, 0), link(10, 10), link(10, 20), link(20, 20), link(30, 20)];

  assert.equal(costOf([layer]).crossings, 0);
});

test("links of different layers never cross", () => {
  assert.equal(costOf([[link(0, 10)], [link(10, 0)]]).crossings, 0);
});

test("every pair of links that swap their order counts", () => {
  const reversed = [link(0, 30), link(10, 20), link(20, 10), link(30, 0)];

  assert.equal(costOf([reversed]).crossings, 6);
});

test("travel is how far the links run up or down, summed", () => {
  assert.equal(costOf([[link(0, 10), link(20, 5)], [link(7, 7)]]).travel, 25);
});
