import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

import { knownClasses } from "../model/graph.ts";

test("every class a node can get has a style", async () => {
  const stylesheet = await readFile(new URL("../../style.css", import.meta.url), "utf8");

  assert.deepEqual([...knownClasses].filter((c) => !stylesheet.includes(`.node.${c} `)), []);
});
