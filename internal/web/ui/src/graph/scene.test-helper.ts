// For the tests only (tsconfig.build.json leaves it out of the UI): the graphs
// the scene's tests draw, and readers of what they draw.
import assert from "node:assert/strict";

import type { GraphJSON, NodeJSON } from "../model/graph.ts";
import { modelOf } from "../model/model.ts";
import { scene, type SceneNode } from "./scene.ts";
import type { Part, SceneEdge } from "./scene-types.ts";

export const web: NodeJSON = { id: "entrypoint:web", kind: "entrypoint", name: "web", address: ":80", zone: "public", zoneSource: "configured" };
export const app: NodeJSON = {
  id: "router:app@docker",
  kind: "router",
  name: "app@docker",
  status: "enabled",
  hosts: ["app.example"],
  paths: ["/api"],
};
export const appService: NodeJSON = { id: "service:app@docker", kind: "service", name: "app@docker" };

export const chain: GraphJSON = {
  nodes: [web, app, appService],
  edges: [
    { from: "entrypoint:web", to: "router:app@docker" },
    { from: "router:app@docker", to: "service:app@docker" },
  ],
  routerOrders: [{ entryPoint: "entrypoint:web", routers: ["router:app@docker"] }],
};

export const nodeOf = (graph: GraphJSON, id: string): SceneNode => {
  const found = scene(modelOf(graph)).nodes.find((node) => node.id === id);
  assert.ok(found, `no node ${id}`);
  return found;
};

export const texts = (node: SceneNode): readonly string[] => node.parts.flatMap((part: Part) => part.text ?? []);

export type Sides = { readonly left: number; readonly right: number; readonly middle: number };

export const sidesOf = ({ box }: SceneNode): Sides => ({ left: box.x, right: box.x + box.width, middle: box.y + box.height / 2 });

// Entrypoints a, b, c each with a row of their own, so b sits between a and c.
export const entryPointWithRow = (name: string, redirectTo?: string): readonly [NodeJSON, NodeJSON] => [
  { ...web, id: `entrypoint:${name}`, name, ...(redirectTo === undefined ? {} : { redirectTo }) },
  { ...app, id: `router:${name}`, name },
];

export const redirectAroundB: GraphJSON = {
  nodes: [...entryPointWithRow("a", "entrypoint:c"), ...entryPointWithRow("b"), ...entryPointWithRow("c")],
  edges: ["a", "b", "c"].map((name) => ({ from: `entrypoint:${name}`, to: `router:${name}` })),
};

export const redirectOf = (graph: GraphJSON): SceneEdge => {
  const found = scene(modelOf(graph)).edges.find((edge) => edge.classes.includes("redirect"));
  assert.ok(found, "no redirect edge");
  return found;
};

export const xsOf = (path: string): readonly number[] =>
  (path.match(/-?\d+(\.\d+)?/g) ?? []).map(Number).filter((_, i) => i % 2 === 0);

export const guarded: GraphJSON = {
  ...chain,
  nodes: [web, { ...app, middlewares: ["auth@file"], ways: [{ entryPoint: "entrypoint:web", guard: "none" }] }, appService],
  middlewares: [{ name: "auth@file", type: "forwardauth", role: "other" }],
};
