import assert from "node:assert/strict";
import { test } from "node:test";

import type { FindingJSON, NodeJSON } from "../model/graph.ts";
import { modelOf } from "../model/model.ts";
import { scene } from "./scene.ts";
import { chain } from "./scene.test-helper.ts";

test("a placeholder and an explained unused service have a help bubble inside the right end of their box", () => {
  const noop: NodeJSON = { id: "service:noop@internal", kind: "service", name: "noop@internal", placeholder: true };
  const byDefault: NodeJSON = { id: "service:a-b@docker", kind: "service", name: "a-b@docker" };
  const own: NodeJSON = { id: "service:own@file", kind: "service", name: "own@file" };
  const unused = (node: NodeJSON, detail?: string): FindingJSON => ({ check: "unused-service", level: "note", node: node.id, title: "unused", ...(detail === undefined ? {} : { detail }) });
  const drawn = scene(modelOf({ ...chain, nodes: [...chain.nodes, noop, byDefault, own], findings: [unused(byDefault, "why it is there"), unused(own)] }));
  const rightEndOf = (id: string) => {
    const { box } = drawn.nodes.find((node) => node.id === id) ?? assert.fail(`no box ${id}`);
    return { x: box.x + box.width - 12, y: box.y + box.height / 2 };
  };

  assert.deepEqual(
    drawn.nodes.flatMap((node) => (node.help === undefined ? [] : [{ id: node.id, help: node.help }])).toSorted((a, b) => a.id.localeCompare(b.id)),
    [
      { id: byDefault.id, help: { at: rightEndOf(byDefault.id), topic: "default-service", detail: "why it is there" } },
      { id: noop.id, help: { at: rightEndOf(noop.id), topic: "placeholder" } },
    ],
  );
});
