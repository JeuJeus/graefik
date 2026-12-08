// The imperative shell of the UI: DOM and network access live only here.
import type { Core as GraphView, ElementDefinition, LayoutOptions } from "cytoscape";

import cytoscape from "../vendor/cytoscape.esm.min.mjs";

import { type Element, type GraphJSON, toElements } from "./graph.ts";
import { graphStyle } from "./style.ts";

/** The page elements the UI works with. */
type Page = {
  readonly status: HTMLElement;
  readonly graph: HTMLElement;
  readonly refresh: HTMLElement;
};

const findPage = (document: Document): Page | undefined => {
  const status = document.querySelector<HTMLElement>("#status");
  const graph = document.querySelector<HTMLElement>("#graph");
  const refresh = document.querySelector<HTMLElement>("#refresh");
  return status === null || graph === null || refresh === null ? undefined : { status, graph, refresh };
};

const mount = (page: Page): Promise<void> => {
  const view = cytoscape({ container: page.graph, style: graphStyle });
  page.refresh.addEventListener("click", () => {
    load(page.status, view);
  });
  return load(page.status, view);
};

const load = async (status: HTMLElement, view: GraphView): Promise<void> => {
  status.textContent = "Loading…"; // set synchronously, before the first await
  const graph = await fetchGraph("/api/graph");
  if (graph === undefined) {
    status.textContent = "Routing data unavailable";
    return;
  }
  render(view, graph);
  status.textContent = summary(graph);
};

// fetchGraph resolves to undefined on any failure: network, HTTP status or JSON.
const fetchGraph = async (url: string): Promise<GraphJSON | undefined> => {
  const response = await fetch(url).catch(() => undefined);
  return response?.ok === true ? parseGraph(response) : undefined;
};

const parseGraph = (response: Response): Promise<GraphJSON | undefined> =>
  response.json().then(
    (json: unknown) => json as GraphJSON,
    () => undefined,
  );

const render = (view: GraphView, graph: GraphJSON): void => {
  replaceElements(view, toElements(graph));
  view.layout(layoutOptions(view)).run();
};

const replaceElements = (view: GraphView, elements: readonly Element[]): void => {
  view.elements().remove();
  view.add(elements.map(toCytoscapeElement));
};

// Cytoscape's API takes mutable arrays; our elements are readonly.
const toCytoscapeElement = (element: Element): ElementDefinition => ({
  ...element,
  classes: "classes" in element ? [...element.classes] : [],
});

// Without a boundingBox, breadthfirst lays out within view.extent() - the
// current, zoomed viewport - so each refresh spread the graph further and fit
// zoomed out further. The container size keeps it independent of zoom.
const layoutOptions = (view: GraphView): LayoutOptions => ({
  name: "breadthfirst",
  directed: true,
  boundingBox: { x1: 0, y1: 0, w: view.width(), h: view.height() },
});

const summary = (graph: GraphJSON): string =>
  `Loaded ${String(graph.nodes.length)} nodes, ${String(graph.edges.length)} edges`;

const start = (page: Page | undefined): Promise<void> => (page === undefined ? Promise.resolve() : mount(page));

start(findPage(document));
