// The imperative shell of the UI: DOM and network access live only here.
import cytoscape from "../vendor/cytoscape.esm.min.mjs";

import { type GraphJSON, toElements } from "./graph.ts";

const load = async (status: HTMLElement, container: HTMLElement): Promise<void> => {
  const response = await fetch("/api/graph");
  if (!response.ok) {
    status.textContent = "Routing data unavailable";
    return;
  }
  const graph = (await response.json()) as GraphJSON;
  cytoscape({
    container,
    elements: toElements(graph).map((e) => ({ ...e, classes: "classes" in e ? [...e.classes] : [] })),
    layout: { name: "breadthfirst", directed: true },
  });
  status.textContent = `Loaded ${String(graph.nodes.length)} nodes, ${String(graph.edges.length)} edges`;
};

const start = (status: HTMLElement | null, container: HTMLElement | null): Promise<void> =>
  status === null || container === null ? Promise.resolve() : load(status, container);

start(document.querySelector("#status"), document.querySelector("#graph"));
