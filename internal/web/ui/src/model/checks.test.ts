import assert from "node:assert/strict";
import { test } from "node:test";

import { isString, listOf, oneOf, optional, shaped } from "./checks.ts";

const kinds = ["router", "service"] as const;

type Example = { readonly kind: (typeof kinds)[number]; readonly name?: string; readonly tags?: readonly string[] };

const isExample = shaped<Example>({ kind: oneOf(kinds), name: optional(isString), tags: optional(listOf(isString)) });

test("a shape passes with its required fields, its optional ones left out", () => {
  assert.equal(isExample({ kind: "router" }), true);
  assert.equal(isExample({ kind: "service", name: "api", tags: ["a"] }), true);
});

test("a shape fails without a required field or with a field of the wrong type", () => {
  assert.deepEqual([isExample({}), isExample({ kind: "router", name: 1 }), isExample({ kind: "router", tags: [1] })], [false, false, false]);
});

test("one of a fixed set of values passes only with one of them", () => {
  assert.deepEqual([isExample({ kind: "entrypoint" }), isExample({ kind: 1 })], [false, false]);
});

// The type check is the test here: each line fails it, and tsc fails on an
// expect-error that has nothing to expect.
export const typeErrors = [
  // @ts-expect-error a field of the type has no check
  shaped<Example>({ kind: oneOf(kinds), name: optional(isString) }),
  // @ts-expect-error a check wider than its field's type
  shaped<Example>({ kind: isString, name: optional(isString), tags: optional(listOf(isString)) }),
  // @ts-expect-error a required field checked as optional
  shaped<Example>({ kind: optional(oneOf(kinds)), name: optional(isString), tags: optional(listOf(isString)) }),
  // @ts-expect-error a check for a field the type doesn't have
  shaped<Example>({ kind: oneOf(kinds), name: optional(isString), tags: optional(listOf(isString)), extra: isString }),
];
