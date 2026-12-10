import assert from "node:assert/strict";
import { test } from "node:test";

import type { Way } from "../exposure/exposure.ts";
import type { GraphJSON, NodeJSON } from "../model/graph.ts";
import {
  hopNotes,
  type HopJSON,
  hopRisk,
  parseTraceJSON,
  pathOf,
  type Step,
  traceFailureText,
  traceRequestOf,
  verdictOf,
} from "./trace.ts";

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

const hop = (fields: Partial<HopJSON>): HopJSON => ({ entryPoint: "web", outcome: "routed", ...fields });

test("the verdict says in words what happens to the request", () => {
  const hops = [
    hop({ service: "whoami@file" }),
    hop({ outcome: "not found" }),
    hop({ outcome: "redirected", redirectedBy: "to-https@file" }),
    hop({ outcome: "ambiguous", tied: ["a@file", "b@file"] }),
    hop({ outcome: "redirect loop" }),
    hop({ outcome: "rejected", rejectedBy: "lan-allow@file" }),
    hop({ outcome: "rejected", deniedEncodedCharacter: "%2F" }),
    hop({ outcome: "something new" }),
  ];

  assert.deepEqual(hops.map(verdictOf), [
    "Reaches whoami@file",
    "No router matches: Traefik answers 404",
    "Redirected by to-https@file",
    "Ambiguous: a@file, b@file match in undefined order (same priority)",
    "Redirect loop: the entrypoint redirect leads back to an entrypoint already passed",
    "Rejected by lan-allow@file",
    "Rejected by the entrypoint: it denies %2F in the path",
    "Outcome: something new",
  ]);
});

test("an outcome named like a built-in property is an unknown outcome", () => {
  assert.deepEqual(["constructor", "toString"].map((outcome) => verdictOf(hop({ outcome }))), [
    "Outcome: constructor",
    "Outcome: toString",
  ]);
});

test("a hop's notes name the routers that may take the request instead", () => {
  const notes = hopNotes(hop({ candidates: ["by-header@file"], precedenceOver: ["same@docker"] }));

  assert.deepEqual(notes, [
    "by-header@file is tried first and may take the request: its rule depends on more than the URL",
    "same@docker may match too: it comes after only by the assumed providers.precedence",
  ]);
});

const graph: GraphJSON = {
  nodes: [{ id: "entrypoint:websecure", kind: "entrypoint", name: "websecure", address: ":443", zone: "public" }],
  edges: [],
  middlewares: [
    { name: "lan-allow@file", type: "IPAllowList", role: "allow" },
    { name: "auth@file", type: "ForwardAuth", role: "login" },
  ],
};

// Each step as "label [chips] details".
const outline = (steps: readonly Step[]): readonly string[] =>
  steps.map((step) =>
    [step.label, `[${step.gates.map((gate) => `${gate.label}:${gate.classes.join(".")}`).join(" ")}]`, ...step.details].join(" "),
  );

test("a hop's path runs from its entrypoint through its routers to the service and its servers", () => {
  const [traced] = routed.hops;

  assert.deepEqual(outline(pathOf(graph, traced ?? hop({}))), [
    "websecure :443 (TLS) [lan-allow:role-allow.ep]",
    "api@file []",
    "api-v1@file [auth:role-login]",
    "whoami@file [] http://10.0.0.2:80",
  ]);
});

test("a hop without a service ends at its last router", () => {
  const steps = pathOf(graph, hop({ outcome: "not found", routers: [{ name: "parent@file" }] }));

  assert.deepEqual(outline(steps), ["web []", "parent@file []"]);
});

// websecure is public; open serves there without a login, guarded behind one.
const exposed: GraphJSON = {
  ...graph,
  nodes: [
    ...graph.nodes,
    { id: "router:open@file", kind: "router", name: "open@file", ways: [{ entryPoint: "websecure", guard: "none" }] },
    { id: "router:guarded@file", kind: "router", name: "guarded@file", ways: [{ entryPoint: "websecure", guard: "login" }] },
  ],
};

test("a routed hop's risk is the graph's risk for its last router on that entrypoint", () => {
  const routedThrough = (name: string): HopJSON =>
    hop({ entryPoint: "websecure", routers: [{ name: "parent@file" }, { name }], service: "s" });

  assert.deepEqual([hopRisk(exposed, routedThrough("open@file")), hopRisk(exposed, routedThrough("guarded@file"))], [
    "danger",
    undefined,
  ]);
});

test("a hop that reaches no service has no risk", () => {
  const stopped = hop({ entryPoint: "websecure", outcome: "rejected", routers: [{ name: "open@file" }], rejectedBy: "x" });

  assert.equal(hopRisk(exposed, stopped), undefined);
});

test("a failed trace says why in fixed words, never the server's", () => {
  assert.deepEqual([400, 502, 500, undefined].map(traceFailureText), [
    "Not traced: the URL or the entrypoint is not valid",
    "Not traced: routing data unavailable",
    "Not traced: the trace failed",
    "Not traced: the trace failed",
  ]);
});

// A host card's way in to a router on websecure, with the paths it shows.
const wayTo = (router: Partial<NodeJSON>, paths: readonly string[] = []): { graph: GraphJSON; way: Way } => {
  const [entryPoint] = graph.nodes;
  return {
    graph: { ...graph, nodes: [...graph.nodes, { id: "router:r", kind: "router", name: "r", ...router }] },
    way: { row: { router: "router:r", entryPoint: entryPoint?.id, depth: 0 }, entryPoint, paths },
  };
};

test("a way to an exact host and path traces that URL, over https for a TLS router", () => {
  const { graph: withRouter, way } = wayTo({ tls: true, hosts: ["app.example"], paths: ["/api"] }, ["/api"]);

  assert.deepEqual(traceRequestOf(withRouter, "app.example", way), {
    entryPoint: "websecure",
    url: "https://app.example/api",
    complete: true,
  });
});

test("a way without a path traces the host's root", () => {
  const { graph: withRouter, way } = wayTo({ hosts: ["app.example"] });

  assert.deepEqual(traceRequestOf(withRouter, "app.example", way), { entryPoint: "websecure", url: "http://app.example/", complete: true });
});

test("a host or path the rule only matches by pattern is left for the user to fill in", () => {
  const anyHost = wayTo({ anyHost: true, paths: ["/api"] }, ["/api"]);
  const wildcard = wayTo({ hosts: ["*.example"] });
  const pathPattern = wayTo({ hosts: ["app.example"], pathPatterns: ["^/v[0-9]+"] }, ["^/v[0-9]+"]);

  assert.deepEqual(
    [
      traceRequestOf(anyHost.graph, "any host", anyHost.way),
      traceRequestOf(wildcard.graph, "*.example", wildcard.way),
      traceRequestOf(pathPattern.graph, "app.example", pathPattern.way),
    ],
    [
      { entryPoint: "websecure", url: "http:///api", complete: false },
      { entryPoint: "websecure", url: "http:///", complete: false },
      { entryPoint: "websecure", url: "http://app.example/", complete: false },
    ],
  );
});

test("a child's exact hosts are the ones its parents let through", () => {
  const { graph: withRouter, way } = wayTo({ hosts: ["a.example"], effectiveHosts: { hostPatterns: ["^a"] } });

  assert.equal(traceRequestOf(withRouter, "a.example", way)?.complete, false);
});

test("a way with no known entrypoint can't be traced", () => {
  const { graph: withRouter, way } = wayTo({ hosts: ["app.example"] });

  assert.equal(traceRequestOf(withRouter, "app.example", { ...way, entryPoint: undefined }), undefined);
});
