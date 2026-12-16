import assert from "node:assert/strict";
import { test } from "node:test";

import { fadedKeys, hiddenNote, kept } from "./filter.ts";
import type { FindingJSON, GraphJSON, NodeJSON } from "../model/graph.ts";
import { rowKey } from "../model/rows.ts";
import { modelOf } from "../model/model.ts";

const router = (name: string, fields: Partial<NodeJSON>): NodeJSON => ({
  id: `router:${name}`,
  kind: "router",
  name,
  status: "enabled",
  ways: [{ entryPoint: "entrypoint:web", guard: "none" }],
  ...fields,
});

// Routers on the one entrypoint "web".
const graphOf = (routers: readonly NodeJSON[], findings: readonly FindingJSON[] = []): GraphJSON => ({
  nodes: [{ id: "entrypoint:web", kind: "entrypoint", name: "web", zone: "lan" }, ...routers],
  edges: routers.map((node) => ({ from: "entrypoint:web", to: node.id })),
  findings,
});

const rowOf = (name: string): string => rowKey({ router: `router:${name}`, entryPoint: "entrypoint:web" });

const outline = (graph: GraphJSON, term: string, findingsOnly = false) => {
  const shown = kept(modelOf(graph), { term, findingsOnly });
  return { hosts: [...shown.hosts].toSorted(), rows: [...shown.rows].toSorted() };
};

test("a search keeps the hosts it is part of, and the rows that are their ways in", () => {
  const graph = graphOf([router("photos", { hosts: ["photos.example"] }), router("mail", { hosts: ["mail.example"] })]);

  assert.deepEqual(outline(graph, "PHOTO"), { hosts: ["photos.example"], rows: [rowOf("photos")] });
});

test("a search also keeps a host when it is part of a way's router name or path", () => {
  const graph = graphOf([
    router("immich@docker", { hosts: ["photos.example"] }),
    router("mail", { hosts: ["mail.example"], paths: ["/webmail"] }),
    router("wiki", { hosts: ["wiki.example"] }),
  ]);

  assert.deepEqual(outline(graph, "immich").hosts, ["photos.example"]);
  assert.deepEqual(outline(graph, "/WEB").hosts, ["mail.example"]);
});

test("findings only keeps the hosts with an error or a warning on one of their routers, a note colouring no row not counting", () => {
  const graph = graphOf(
    [
      router("broken", { hosts: ["broken.example"] }),
      router("shaky", { hosts: ["shaky.example"] }),
      router("noted", { hosts: ["noted.example"] }),
      router("fine", { hosts: ["fine.example"] }),
    ],
    [
      { level: "error", node: "router:broken", title: "Error" },
      { level: "warning", node: "router:shaky", title: "Warning" },
      { level: "note", node: "router:noted", title: "Note" },
    ],
  );

  assert.deepEqual(outline(graph, "", true).hosts, ["broken.example", "shaky.example"]);
  assert.deepEqual(outline(graph, "broken", true).hosts, ["broken.example"]);
});

// Serving the Internet without a login is only a note, but its row is red: the toggle keeps what the colours flag.
test("findings only keeps a host whose row is red without an error or a warning", () => {
  const open = router("open", { hosts: ["open.example"] });
  const graph: GraphJSON = {
    nodes: [{ id: "entrypoint:web", kind: "entrypoint", name: "web", zone: "public" }, open, router("fine", { hosts: ["fine.example"], ways: [{ entryPoint: "entrypoint:web", guard: "login" }] })],
    edges: [{ from: "entrypoint:web", to: "router:open" }, { from: "entrypoint:web", to: "router:fine" }],
    findings: [{ level: "note", node: "router:open", title: "Public router without login" }],
  };

  assert.deepEqual(outline(graph, "", true).hosts, ["open.example"]);
});

// A disabled router is a way into no host: only an active filter fades it.
test("without a search or findings only, every row stays, even one that is a way into no host", () => {
  const graph = graphOf([router("app", { hosts: ["app.example"] }), router("old", { hosts: ["old.example"], status: "disabled" })]);

  assert.deepEqual(outline(graph, "  ").rows, [rowOf("app"), rowOf("old")]);
  assert.deepEqual(outline(graph, "old").rows, []);
});

// Entrypoints and services stay as they are; only the dropped rows fade.
test("the faded keys are the rows the filter drops, nothing else in the drawing", () => {
  const graph = graphOf([router("photos", { hosts: ["photos.example"] }), router("mail", { hosts: ["mail.example"] })]);

  assert.deepEqual([...fadedKeys(modelOf(graph), kept(modelOf(graph), { term: "photo", findingsOnly: false }))], [rowOf("mail")]);
});

test("the hidden note names the selected hosts the filter hides, and is empty when it hides none", () => {
  const graph = graphOf([router("photos", { hosts: ["photos.example"] }), router("mail", { hosts: ["mail.example"] })]);
  const shown = kept(modelOf(graph), { term: "photo", findingsOnly: false });

  assert.equal(hiddenNote(["photos.example", "mail.example"], shown), "Hidden by the search or At-risk hosts only: mail.example");
  assert.equal(hiddenNote(["photos.example"], shown), "");
});
