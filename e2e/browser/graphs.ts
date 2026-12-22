// The graphs and trace answers more than one spec opens the page with.
import type { GraphJSON, NodeJSON } from "../../internal/web/ui/src/model/graph.ts";
import type { TraceJSON } from "../../internal/web/ui/src/model/trace-json.ts";

export const chain = {
  nodes: [
    { id: "entrypoint:web", kind: "entrypoint", name: "web" },
    { id: "router:app", kind: "router", name: "app", status: "enabled" },
    { id: "service:app", kind: "service", name: "app" },
  ],
  edges: [
    { from: "entrypoint:web", to: "router:app" },
    { from: "router:app", to: "service:app" },
  ],
} satisfies GraphJSON;

// Two hosts on one public entrypoint: selecting one leaves the other dimmed.
export const twoHosts = {
  nodes: [
    { id: "entrypoint:web", kind: "entrypoint", name: "web", zone: "public" },
    ...["app", "other"].flatMap((name): NodeJSON[] => [
      { id: `router:${name}`, kind: "router", name, status: "enabled", hosts: [`${name}.example`], ways: [{ entryPoint: "entrypoint:web", guard: "none" }] },
      { id: `service:${name}`, kind: "service", name },
    ]),
  ],
  edges: ["app", "other"].flatMap((name) => [
    { from: "entrypoint:web", to: `router:${name}` },
    { from: `router:${name}`, to: `service:${name}` },
  ]),
} satisfies GraphJSON;

// Enough hosts that the panel scrolls, other.example's card among the first.
export const manyHosts = {
  nodes: [
    ...twoHosts.nodes,
    ...Array.from({ length: 30 }, (_, i): NodeJSON => ({
      id: `router:z${String(i)}`,
      kind: "router",
      name: `z${String(i)}`,
      status: "enabled",
      hosts: [`z${String(i)}.example`],
      ways: [{ entryPoint: "entrypoint:web", guard: "none" }],
    })),
  ],
  edges: [...twoHosts.edges, ...Array.from({ length: 30 }, (_, i) => ({ from: "entrypoint:web", to: `router:z${String(i)}` }))],
} satisfies GraphJSON;

// app has a warning; other is behind a login, so nothing flags it.
export const withWarning = {
  ...twoHosts,
  nodes: twoHosts.nodes.map((node) => (node.id === "router:other" ? { ...node, ways: [{ entryPoint: "entrypoint:web", guard: "login" }] } : node)),
  findings: [{ level: "warning", node: "router:app", title: "Tried before a login" }],
} satisfies GraphJSON;

// A router serving the Internet without a login is the main risk: its row says
// so in its border and with a gap chip.
export const publicWithoutLogin = {
  ...chain,
  nodes: chain.nodes.map((node): NodeJSON => {
    if (node.kind === "entrypoint") return { ...node, zone: "public" };
    return node.kind === "router" ? { ...node, ways: [{ entryPoint: "entrypoint:web", guard: "none" }] } : node;
  }),
} satisfies GraphJSON;

// Trace: where a URL arriving on an entrypoint goes, as /api/trace says.
export const traced = {
  hops: [
    {
      entryPoint: "entrypoint:web",
      outcome: "routed",
      entryPointMiddlewares: ["<i>headers</i>@file"],
      routers: [{ router: "router:<b>app</b>", middlewares: ["strip@file"] }],
      service: "service:app",
      servers: ["http://10.0.0.2:80"],
      candidates: ["router:by-header@file"],
    },
  ],
} satisfies TraceJSON;
