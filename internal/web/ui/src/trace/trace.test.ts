import assert from "node:assert/strict";
import { test } from "node:test";

import type { Way } from "../model/exposure.ts";
import type { GraphJSON, KindJSON, NodeJSON } from "../model/graph.ts";
import { modelOf } from "../model/model.ts";
import type { HopJSON, OutcomeJSON, TraceJSON } from "../model/trace-json.ts";
import {
  hopNotes,
  hopRisk,
  hopTone,
  pathOf,
  type Step,
  traceFailureText,
  traceRequestOf,
  traceSummary,
  urlSuggestions,
  verdictOf,
} from "./trace.ts";

const named = (kind: KindJSON, names: readonly string[]): readonly NodeJSON[] => names.map((name) => ({ id: `${kind}:${name}`, kind, name }));

const graph: GraphJSON = {
  nodes: [
    { id: "entrypoint:websecure", kind: "entrypoint", name: "websecure", address: ":443", zone: "public" },
    ...named("entrypoint", ["web"]),
    ...named("router", ["parent@file", "api@file", "api-v1@file", "a@file", "b@file", "by-header@file", "same@docker"]),
    ...named("service", ["whoami@file"]),
  ],
  edges: [],
  middlewares: [
    { name: "lan-allow@file", type: "IPAllowList", role: "allow" },
    { name: "auth@file", type: "ForwardAuth", role: "login" },
  ],
};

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
} satisfies TraceJSON;

const hop = (fields: Partial<HopJSON>): HopJSON => ({ entryPoint: "entrypoint:web", outcome: "routed", ...fields });

test("the verdict says in words what happens to the request", () => {
  const hops = [
    hop({ service: "service:whoami@file" }),
    hop({ outcome: "not found" }),
    hop({ outcome: "redirected", redirectedBy: "to-https@file" }),
    hop({ outcome: "ambiguous", tied: ["router:a@file", "router:b@file"] }),
    hop({ outcome: "redirect loop" }),
    hop({ outcome: "rejected", rejectedBy: "lan-allow@file" }),
    hop({ outcome: "rejected", deniedEncodedCharacter: "%2F" }),
    hop({ outcome: "something new" as OutcomeJSON }),
  ];

  assert.deepEqual(hops.map((each) => verdictOf(modelOf(graph), each)), [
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
  assert.deepEqual(["constructor", "toString"].map((outcome) => verdictOf(modelOf(graph), hop({ outcome: outcome as OutcomeJSON }))), [
    "Outcome: constructor",
    "Outcome: toString",
  ]);
});

test("a hop's notes name the routers that may take the request instead", () => {
  const notes = hopNotes(modelOf(graph), hop({ candidates: ["router:by-header@file"], precedenceOver: ["router:same@docker"] }));

  assert.deepEqual(notes, [
    "by-header@file is tried first and may take the request: its rule depends on more than the URL",
    "same@docker may match too: it comes after only by the assumed providers.precedence",
  ]);
});


// Each step as "label [chips] details".
const outline = (steps: readonly Step[]): readonly string[] =>
  steps.map((step) =>
    [step.label, `[${step.gates.map((gate) => `${gate.label}:${gate.classes.join(".")}`).join(" ")}]`, ...step.details].join(" "),
  );

test("a hop's path runs from its entrypoint through its routers to the service and its servers", () => {
  const [traced] = routed.hops;

  assert.deepEqual(outline(pathOf(modelOf(graph), traced ?? hop({}))), [
    "websecure :443 (TLS) [lan-allow:role-allow.ep]",
    "api@file []",
    "api-v1@file [auth:role-login]",
    "whoami@file [] http://10.0.0.2:80",
  ]);
});

test("a hop without a service ends at its last router", () => {
  const steps = pathOf(modelOf(graph), hop({ outcome: "not found", routers: [{ router: "router:parent@file" }] }));

  assert.deepEqual(outline(steps), ["web []", "parent@file []"]);
});

// websecure is public; open serves there without a login, guarded behind one.
const exposed: GraphJSON = {
  ...graph,
  nodes: [
    ...graph.nodes,
    { id: "router:open@file", kind: "router", name: "open@file", ways: [{ entryPoint: "entrypoint:websecure", guard: "none" }] },
    { id: "router:guarded@file", kind: "router", name: "guarded@file", ways: [{ entryPoint: "entrypoint:websecure", guard: "login" }] },
  ],
};

test("a routed hop's risk is the graph's risk for its last router on that entrypoint", () => {
  const routedThrough = (name: string): HopJSON =>
    hop({ entryPoint: "entrypoint:websecure", routers: [{ router: "router:parent@file" }, { router: name }], service: "s" });

  assert.deepEqual([hopRisk(modelOf(exposed), routedThrough("router:open@file")), hopRisk(modelOf(exposed), routedThrough("router:guarded@file"))], [
    "danger",
    undefined,
  ]);
});

test("a hop that reaches no service has no risk", () => {
  const stopped = hop({ entryPoint: "entrypoint:websecure", outcome: "rejected", routers: [{ router: "router:open@file" }], rejectedBy: "x" });

  assert.equal(hopRisk(modelOf(exposed), stopped), undefined);
});

// Routed: the graph's risk. A request that goes no further is a note when Traefik stops it on
// purpose (a rejection, a redirect) and a warning when the routing is at fault (no router, a tie, a loop).
test("a hop's tone is its risk when routed, else follows how the request ended", () => {
  const toneOf = (outcome: string): string | undefined => hopTone(modelOf(exposed), hop({ outcome: outcome as OutcomeJSON, entryPoint: "entrypoint:websecure", routers: [{ router: "router:open@file" }], service: "s" }));

  assert.deepEqual(["routed", "rejected", "redirected", "not found", "ambiguous", "redirect loop", "other"].map(toneOf), [
    "danger",
    "note",
    "note",
    "warn",
    "warn",
    "warn",
    undefined,
  ]);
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

  assert.deepEqual(traceRequestOf(modelOf(withRouter), "app.example", way), {
    entryPoint: "websecure",
    url: "https://app.example/api",
    complete: true,
  });
});

test("a way without a path traces the host's root", () => {
  const { graph: withRouter, way } = wayTo({ hosts: ["app.example"] });

  assert.deepEqual(traceRequestOf(modelOf(withRouter), "app.example", way), { entryPoint: "websecure", url: "http://app.example/", complete: true });
});

test("a host or path the rule only matches by pattern is left for the user to fill in", () => {
  const anyHost = wayTo({ anyHost: true, paths: ["/api"] }, ["/api"]);
  const wildcard = wayTo({ hosts: ["*.example"] });
  const pathPattern = wayTo({ hosts: ["app.example"], pathPatterns: ["^/v[0-9]+"] }, ["^/v[0-9]+"]);

  assert.deepEqual(
    [
      traceRequestOf(modelOf(anyHost.graph), "any host", anyHost.way),
      traceRequestOf(modelOf(wildcard.graph), "*.example", wildcard.way),
      traceRequestOf(modelOf(pathPattern.graph), "app.example", pathPattern.way),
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

  assert.equal(traceRequestOf(modelOf(withRouter), "a.example", way)?.complete, false);
});

test("a way with no known entrypoint can't be traced", () => {
  const { graph: withRouter, way } = wayTo({ hosts: ["app.example"] });

  assert.equal(traceRequestOf(modelOf(withRouter), "app.example", { ...way, entryPoint: undefined }), undefined);
});

// Routers served on the entrypoints, as Go reports them: an edge and a way in from each.
const servedOn = (routers: readonly (Partial<NodeJSON> & { readonly name: string; readonly on: readonly string[] })[]): GraphJSON => ({
  ...graph,
  nodes: [...graph.nodes, ...routers.map(({ on, ...router }) => ({ ...router, id: `router:${router.name}`, kind: "router" as const, ways: on.map((entryPoint) => ({ entryPoint: `entrypoint:${entryPoint}`, guard: "none" as const })) }))],
  edges: routers.flatMap(({ name, on }) => on.map((entryPoint) => ({ from: `entrypoint:${entryPoint}`, to: `router:${name}` }))),
});

test("the URLs suggested on an entrypoint are its routers' hosts with the paths their rules name, sorted", () => {
  const served = servedOn([
    { name: "app", on: ["websecure"], tls: true, hosts: ["b.example", "a.example"], paths: ["/api", "/static"] },
    { name: "plain", on: ["websecure"], hosts: ["c.example"] },
    { name: "elsewhere", on: ["web"], hosts: ["d.example"] },
  ]);

  assert.deepEqual(urlSuggestions(modelOf(served), "websecure"), [
    "http://c.example/",
    "https://a.example/api",
    "https://a.example/static",
    "https://b.example/api",
    "https://b.example/static",
  ]);
});

test("hosts and paths a rule matches only by pattern are not suggested", () => {
  const served = servedOn([
    { name: "any", on: ["web"], anyHost: true, paths: ["/any"] },
    { name: "regexp", on: ["web"], hostPatterns: ["^a"], paths: ["/regexp"] },
    { name: "wildcard", on: ["web"], hosts: ["*.example"] },
    { name: "versioned", on: ["web"], hosts: ["v.example"], paths: ["/exact"], pathPatterns: ["^/v[0-9]+"] },
  ]);

  assert.deepEqual(urlSuggestions(modelOf(served), "web"), ["http://v.example/exact"]);
});

test("a child router is not suggested: its scheme and paths depend on its parent's", () => {
  const served = servedOn([{ name: "app", on: ["websecure"], tls: true, hosts: ["a.example"], paths: ["/api"] }]);
  const child: NodeJSON = {
    id: "router:v1",
    kind: "router",
    name: "v1",
    effectiveHosts: { hosts: ["a.example"] },
    paths: ["/api/v1"],
    ways: [{ entryPoint: "entrypoint:websecure", guard: "none" }],
  };
  const withChild = { ...served, nodes: [...served.nodes, child], edges: [...served.edges, { from: "router:app", to: "router:v1" }] };

  assert.deepEqual(urlSuggestions(modelOf(withChild), "websecure"), ["https://a.example/api"]);
});

test("the trace's summary for assistive technology is its hops' verdicts, one after another", () => {
  const hops = [hop({ outcome: "redirected", redirectedBy: "to-https@file" }), hop({ outcome: "routed", service: "service:whoami@file" })];

  assert.equal(traceSummary(modelOf(graph), hops), "Redirected by to-https@file. Reaches whoami@file.");
});
