// The imperative shell of the UI: DOM and network access live only here.
import type { Core as Graph } from "cytoscape";

import cytoscape from "../vendor/cytoscape.esm.min.mjs";

import { type GraphJSON, toElements } from "./graph.ts";

const show = (cy: Graph, graph: GraphJSON): void => {
  cy.elements().remove();
  cy.add(toElements(graph).map((e) => ({ ...e, classes: "classes" in e ? [...e.classes] : [] })));
  cy.layout({ name: "breadthfirst", directed: true }).run();
};

const load = async (status: HTMLElement, cy: Graph): Promise<void> => {
  const response = await fetch("/api/graph");
  if (!response.ok) {
    status.textContent = "Routing data unavailable";
    return;
  }
  const graph = (await response.json()) as GraphJSON;
  show(cy, graph);
  status.textContent = `Loaded ${String(graph.nodes.length)} nodes, ${String(graph.edges.length)} edges`;
};

const run = (status: HTMLElement, container: HTMLElement, refresh: HTMLElement): Promise<void> => {
  const cy = cytoscape({ container });
  refresh.addEventListener("click", () => {
    load(status, cy);
  });
  return load(status, cy);
};

const start = (status: HTMLElement | null, container: HTMLElement | null, refresh: HTMLElement | null): Promise<void> =>
  status === null || container === null || refresh === null ? Promise.resolve() : run(status, container, refresh);

start(document.querySelector("#status"), document.querySelector("#graph"), document.querySelector("#refresh"));
