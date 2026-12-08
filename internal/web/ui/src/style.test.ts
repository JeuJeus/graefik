import assert from "node:assert/strict";
import { test } from "node:test";

import { knownClasses } from "./graph.ts";
import { graphStyle } from "./style.ts";

test("every class an element can get has a style", () => {
  const styledClasses = new Set(graphStyle.map((rule) => rule.selector.replace(/^node\./, "")));

  assert.deepEqual([...knownClasses].filter((c) => !styledClasses.has(c)), []);
});
