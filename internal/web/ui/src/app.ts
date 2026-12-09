// The imperative shell of the UI: DOM and network access live only here.
import type {
  Core as GraphView,
  ElementDefinition,
  EventObject,
  EventObjectEdge,
  EventObjectNode,
  LayoutOptions,
} from "cytoscape";

import cytoscape from "../vendor/cytoscape.esm.min.mjs";

import { type DetailRow, type NodeDetails, nodeDetails } from "./details.ts";
import { type Element, type GraphJSON, parseGraphJSON, type Problem, problems, toElements } from "./graph.ts";
import { layout } from "./layout.ts";
import { graphStyle } from "./style.ts";

/** The page elements the UI works with. */
type Page = {
  readonly status: HTMLElement;
  readonly graph: HTMLElement;
  readonly refresh: HTMLButtonElement;
  readonly problems: HTMLElement;
  readonly details: HTMLElement;
  readonly detailsTitle: HTMLElement;
  readonly detailsRows: HTMLElement;
};

const findPage = (document: Document): Page | undefined => {
  const candidates = {
    status: document.querySelector<HTMLElement>("#status"),
    graph: document.querySelector<HTMLElement>("#graph"),
    refresh: document.querySelector<HTMLButtonElement>("#refresh"),
    problems: document.querySelector<HTMLElement>("#problems"),
    details: document.querySelector<HTMLElement>("#details"),
    detailsTitle: document.querySelector<HTMLElement>("#details-title"),
    detailsRows: document.querySelector<HTMLElement>("#details-rows"),
  };
  return isComplete(candidates) ? candidates : undefined;
};

const isComplete = (candidates: { readonly [K in keyof Page]: Page[K] | null }): candidates is Page =>
  Object.values(candidates).every((element) => element !== null);

const mount = (page: Page): Promise<void> => {
  // Fit zooms in on small graphs; beyond this nodes would be blown up.
  const view = cytoscape({ container: page.graph, style: graphStyle, maxZoom: 1.5 });
  hideDetailsOnOtherTaps(page, view);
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
  renderDetails(page, undefined); // the selected node may be gone
  showDetailsOnNodeTap(page, view, graph);
};

// Bound to the nodes, which every load replaces: their listeners go with them,
// and each looks its node up in the graph it was drawn from.
const showDetailsOnNodeTap = (page: Page, view: GraphView, graph: GraphJSON): void => {
  view.nodes().on("tap", (event: EventObjectNode) => {
    renderDetails(page, nodeDetails(graph, event.target.id()));
  });
};

// Bound once: a tap on the background or on an edge hides the details.
const hideDetailsOnOtherTaps = (page: Page, view: GraphView): void => {
  view.on("tap", (event: EventObject) => {
    if (isNodeTap(view, event)) return; // the node's own listener shows its details
    renderDetails(page, undefined);
  });
};

const isNodeTap = (view: GraphView, event: EventObject): event is EventObjectNode =>
  isElementTap(view, event) && event.target.isNode();

const isElementTap = (view: GraphView, event: EventObject): event is EventObjectNode | EventObjectEdge =>
  event.target !== view;

// Text only, like the problems: the details are Traefik's names and messages.
const renderDetails = (page: Page, details: NodeDetails | undefined): void => {
  page.details.toggleAttribute("hidden", details === undefined);
  page.detailsTitle.textContent = details?.title ?? "";
  const document = page.detailsRows.ownerDocument;
  page.detailsRows.replaceChildren(...(details?.rows ?? []).flatMap((row) => detailRow(document, row)));
};

const detailRow = (document: Document, row: DetailRow): readonly HTMLElement[] => [
  textElement(document, "dt", row.term),
  ...row.values.map((value) => textElement(document, "dd", value)),
];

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

const okResponse = (response: Response): Response | Promise<never> =>
  response.ok ? response : Promise.reject(new Error(`HTTP ${String(response.status)}`));

const expectedShape = (json: unknown): GraphJSON | Promise<never> =>
  parseGraphJSON(json) ?? Promise.reject(new Error("unexpected shape of the graph JSON"));

// The page shows one generic message; the console says why, for debugging.
const reportFailure = (reason: unknown): undefined => {
  console.warn(`Routing data unavailable: ${String(reason)}`);
  return undefined;
};

const render = (view: GraphView, graph: GraphJSON): void => {
  replaceElements(view, toElements(graph));
  view.layout(layoutOptions(graph)).run();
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

// Positions come from the pure layout (left to right, few crossings); Cytoscape
// only places the nodes there and fits them into view. A map, not a function:
// Cytoscape's types say a position function gets the id, but it gets the node.
const layoutOptions = (graph: GraphJSON): LayoutOptions => ({
  name: "preset",
  positions: Object.fromEntries(layout(graph)),
  fit: true,
  padding: 40,
});

const summary = (graph: GraphJSON): string =>
  `Loaded ${String(graph.nodes.length)} nodes, ${String(graph.edges.length)} edges`;

const start = (page: Page | undefined): Promise<void> => (page === undefined ? Promise.resolve() : mount(page));

start(findPage(document));
