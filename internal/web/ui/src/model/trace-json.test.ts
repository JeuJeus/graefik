import assert from "node:assert/strict";
import { test } from "node:test";

import { parseTraceJSON } from "./trace-json.ts";

const routed = {
  hops: [
    {
      entryPoint: "websecure",
      tls: true,
      outcome: "routed",
      entryPointMiddlewares: ["lan-allow@file"],
      routers: [{ name: "api@file" }, { name: "api-v1@file", middlewares: ["auth@file"] }],
      service: "whoami@file",
      servers: ["http://10.0.0.2:80"],
    },
  ],
};

test("a trace of the expected shape is accepted as it is", () => {
  assert.equal(parseTraceJSON(routed), routed);
});

test("a trace of another shape is rejected", () => {
  const malformed = [
    undefined,
    { hops: "none" },
    { hops: [{ outcome: "routed" }] },
    { hops: [{ entryPoint: "web", outcome: "routed", routers: [{ name: 1 }] }] },
    { hops: [{ entryPoint: "web", outcome: "routed", servers: [1] }] },
  ];

  assert.deepEqual(malformed.map(parseTraceJSON), malformed.map(() => undefined));
});
