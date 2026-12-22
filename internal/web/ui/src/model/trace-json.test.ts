import assert from "node:assert/strict";
import { test } from "node:test";

import { parseTraceJSON } from "./trace-json.ts";

const routed = {
  hops: [
    {
      entryPoint: "entrypoint:websecure",
      tls: true,
      outcome: "routed",
      entryPointMiddlewares: ["lan-allow@file"],
      routers: [{ router: "router:api@file" }, { router: "router:api-v1@file", middlewares: ["auth@file"] }],
      service: "service:whoami@file",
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
    { hops: [{ entryPoint: "entrypoint:web", outcome: "routed", routers: [{ router: 1 }] }] },
    { hops: [{ entryPoint: "entrypoint:web", outcome: "routed", servers: [1] }] },
    { hops: [{ entryPoint: "entrypoint:web", outcome: "lost" }] },
  ];

  assert.deepEqual(malformed.map(parseTraceJSON), malformed.map(() => undefined));
});
