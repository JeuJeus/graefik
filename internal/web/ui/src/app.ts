// The imperative shell of the UI: DOM and network access live only here.
import type { Core as Graph } from "cytoscape";

import cytoscape from "../vendor/cytoscape.esm.min.mjs";

import { type GraphJSON, toElements } from "./graph.ts";
import { graphStyle } from "./style.ts";

const show = (cy: Graph, graph: GraphJSON): void => {
  cy.elements().remove();
  cy.add(toElements(graph).map((e) => ({ ...e, classes: "classes" in e ? [...e.classes] : [] })));
  // Without a boundingBox, breadthfirst lays out within cy.extent() - the
  // current, zoomed viewport - so each refresh spread the graph further and
  // fit zoomed out further. The container size keeps it independent of zoom.
  cy.layout({ name: "breadthfirst", directed: true, boundingBox: { x1: 0, y1: 0, w: cy.width(), h: cy.height() } }).run();
};

// fetchGraph resolves to undefined on any failure: network, HTTP status or JSON.
const fetchGraph = async (url: string): Promise<GraphJSON | undefined> => {
  const response = await fetch(url).catch(() => undefined);
  return response?.ok === true ? ((await response.json().catch(() => undefined)) as GraphJSON | undefined) : undefined;
};

const load = async (status: HTMLElement, cy: Graph): Promise<void> => {
  status.textContent = "Loading…"; // set synchronously, before the first await
  const graph = await fetchGraph("/api/graph");
  if (graph === undefined) {
    status.textContent = "Routing data unavailable";
    return;
  }
  show(cy, graph);
  status.textContent = `Loaded ${String(graph.nodes.length)} nodes, ${String(graph.edges.length)} edges`;
};

const run = (status: HTMLElement, container: HTMLElement, refresh: HTMLElement): Promise<void> => {
  const cy = cytoscape({ container, style: graphStyle });
  refresh.addEventListener("click", () => {
    load(status, cy);
  });
  return load(status, cy);
};

const start = (status: HTMLElement | null, container: HTMLElement | null, refresh: HTMLElement | null): Promise<void> =>
  status === null || container === null || refresh === null ? Promise.resolve() : run(status, container, refresh);

start(document.querySelector("#status"), document.querySelector("#graph"), document.querySelector("#refresh"));
