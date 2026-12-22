import assert from "node:assert/strict";
import { test } from "node:test";

import { entryPointOptionText } from "./entrypoints.ts";
import type { NodeJSON } from "./graph.ts";

// The trace form's choice names the port and who can reach it, plainly.
test("an entrypoint's option names its port and its reach, saying when it is inferred", () => {
  const base: NodeJSON = { id: "entrypoint:websecure", kind: "entrypoint", name: "websecure", address: ":443" };

  assert.deepEqual(
    [
      entryPointOptionText({ ...base, zone: "lan", zoneSource: "inferred" }),
      entryPointOptionText({ ...base, zone: "public" }),
      entryPointOptionText({ id: "entrypoint:web", kind: "entrypoint", name: "web" }),
    ],
    ["websecure :443 · LAN, inferred", "websecure :443 · Internet", "web · Unknown reach"],
  );
});
