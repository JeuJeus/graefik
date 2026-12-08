// The imperative shell of the UI: DOM and network access live only here.
import type { Core as GraphView, ElementDefinition, LayoutOptions } from "cytoscape";

import cytoscape from "../vendor/cytoscape.esm.min.mjs";

import { type Element, type GraphJSON, parseGraphJSON, type Problem, problems, toElements } from "./graph.ts";
import { graphStyle } from "./style.ts";

/** The page elements the UI works with. */
type Page = {
  readonly status: HTMLElement;
  readonly graph: HTMLElement;
  readonly refresh: HTMLButtonElement;
  readonly problems: HTMLElement;
};

const findPage = (document: Document): Page | undefined => {
  const status = document.querySelector<HTMLElement>("#status");
  const graph = document.querySelector<HTMLElement>("#graph");
  const refresh = document.querySelector<HTMLButtonElement>("#refresh");
  const problemList = document.querySelector<HTMLElement>("#problems");
  return status === null || graph === null || refresh === null || problemList === null
    ? undefined
    : { status, graph, refresh, problems: problemList };
};

const mount = (page: Page): Promise<void> => {
  const view = cytoscape({ container: page.graph, style: graphStyle });
  page.refresh.addEventListener("click", () => {
    load(page, view);
  });
  return load(page, view);
};

// One load at a time (refresh disabled while loading), so a slower earlier
// response cannot overwrite a newer one.
const load = async (page: Page, view: GraphView): Promise<void> => {
  page.status.textContent = "Loading…"; // set synchronously, before the first await
  page.refresh.disabled = true;
  const graph = await fetchGraph("/api/graph").catch(reportFailure);
  page.refresh.disabled = false;
  show(page, view, graph ?? noGraph); // old data must not pass for current
  page.status.textContent = graph === undefined ? "Routing data unavailable" : summary(graph);
};

const noGraph: GraphJSON = { nodes: [], edges: [] };

const show = (page: Page, view: GraphView, graph: GraphJSON): void => {
  render(view, graph);
  renderProblems(page.problems, problems(graph));
};

// Traefik's names and messages are attacker-controllable: text only, never HTML.
const renderProblems = (list: HTMLElement, items: readonly Problem[]): void => {
  list.replaceChildren(...items.map((problem) => problemItem(list.ownerDocument, problem)));
};

const problemItem = (document: Document, problem: Problem): HTMLLIElement => {
  const item = textElement(document, "li", `${problem.router} (${problem.status})`);
  const errors = document.createElement("ul");
  errors.replaceChildren(...problem.errors.map((error) => textElement(document, "li", error)));
  item.append(errors);
  return item;
};

const textElement = <K extends keyof HTMLElementTagNameMap>(
  document: Document,
  tag: K,
  text: string,
): HTMLElementTagNameMap[K] => {
  const element = document.createElement(tag);
  element.textContent = text;
  return element;
};

// fetchGraph rejects with the reason on any failure: network, HTTP status, or
// JSON that is invalid or not of the expected shape.
const fetchGraph = (url: string): Promise<GraphJSON> =>
  fetch(url)
    .then(okResponse)
    .then((response) => response.json())
    .then(expectedShape);

const okResponse = (response: Response): Promise<Response> =>
  response.ok ? Promise.resolve(response) : Promise.reject(new Error(`HTTP ${String(response.status)}`));

const expectedShape = (json: unknown): Promise<GraphJSON> => {
  const graph = parseGraphJSON(json);
  return graph === undefined ? Promise.reject(new Error("unexpected shape of the graph JSON")) : Promise.resolve(graph);
};

// The page shows one generic message; the console says why, for debugging.
const reportFailure = (reason: unknown): undefined => {
  console.warn(`Routing data unavailable: ${String(reason)}`);
  return undefined;
};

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
