// The imperative shell of the UI: DOM and network access live only here.
import { type DetailRow, type NodeDetails, nodeDetails } from "./details.ts";
import { exposure, type HostCard, type Way, wayText } from "./exposure.ts";
import { type FindingItem, findingItems, type Level } from "./findings.ts";
import { entryPointTitle, zoneText } from "./entrypoints.ts";
import { entryPointGates, type Gate, gates } from "./gates.ts";
import { type GraphJSON, parseGraphJSON } from "./graph.ts";
import { type Lane, lanes, type Route, routeNotes } from "./lanes.ts";
import type { Row } from "./rows.ts";
import { type Part, type Scene, scene, type SceneEdge, type SceneNode } from "./scene.ts";
import { tabAfter } from "./tabs.ts";
import {
  hopNotes,
  type HopJSON,
  hopRisk,
  parseTraceJSON,
  pathOf,
  type Step,
  traceFailureText,
  type TraceJSON,
  type TraceRequest,
  traceRequestOf,
  verdictOf,
} from "./trace.ts";
import { fit, follow, type Point, transformOf, type Viewport, wheelFactor, zoomAt } from "./viewport.ts";

/** The page elements the UI works with. */
type Page = {
  readonly status: HTMLElement;
  readonly refresh: HTMLButtonElement;
  readonly details: HTMLElement;
  readonly detailsTitle: HTMLElement;
  readonly detailsRows: HTMLElement;
  readonly drawing: SVGSVGElement;
  readonly viewport: SVGGElement;
  readonly edges: SVGGElement;
  readonly nodes: SVGGElement;
  readonly tabs: HTMLElement;
  readonly sheetHandle: HTMLButtonElement;
  readonly findings: HTMLElement;
  readonly hosts: HTMLElement;
  readonly lanes: HTMLElement;
  readonly traceTab: HTMLElement;
  readonly traceForm: HTMLFormElement;
  readonly traceEntryPoint: HTMLSelectElement;
  readonly traceURL: HTMLInputElement;
  readonly traceButton: HTMLButtonElement;
  readonly traceStatus: HTMLElement;
  readonly traceResult: HTMLElement;
};

const findPage = (document: Document): Page | undefined => {
  const candidates = {
    status: document.querySelector<HTMLElement>("#status"),
    refresh: document.querySelector<HTMLButtonElement>("#refresh"),
    details: document.querySelector<HTMLElement>("#details"),
    detailsTitle: document.querySelector<HTMLElement>("#details-title"),
    detailsRows: document.querySelector<HTMLElement>("#details-rows"),
    drawing: document.querySelector<SVGSVGElement>("#graph svg"),
    viewport: document.querySelector<SVGGElement>("#viewport"),
    edges: document.querySelector<SVGGElement>("#edges"),
    nodes: document.querySelector<SVGGElement>("#nodes"),
    tabs: document.querySelector<HTMLElement>("#panel [role=tablist]"),
    sheetHandle: document.querySelector<HTMLButtonElement>("#panel .sheet-handle"),
    findings: document.querySelector<HTMLElement>("#findings"),
    hosts: document.querySelector<HTMLElement>("#hosts"),
    lanes: document.querySelector<HTMLElement>("#pane-lanes"),
    ...findTracePane(document),
  };
  return isComplete(candidates) ? candidates : undefined;
};

const findTracePane = (document: Document) => ({
  traceTab: document.querySelector<HTMLElement>("#tab-trace"),
  traceForm: document.querySelector<HTMLFormElement>("#trace-form"),
  traceEntryPoint: document.querySelector<HTMLSelectElement>("#trace-entrypoint"),
  traceURL: document.querySelector<HTMLInputElement>("#trace-url"),
  traceButton: document.querySelector<HTMLButtonElement>("#trace-form button"),
  traceStatus: document.querySelector<HTMLElement>("#trace-status"),
  traceResult: document.querySelector<HTMLElement>("#trace-result"),
});

const isComplete = (candidates: { readonly [K in keyof Page]: Page[K] | null }): candidates is Page =>
  Object.values(candidates).every((element) => element !== null);

/** What the shell keeps between events: replaced as a whole, never changed in place. */
type State = {
  readonly graph: GraphJSON;
  // Drawn node → its id: ids are Traefik's, so they never go into the DOM.
  readonly nodeIds: ReadonlyMap<Element, string>;
  // The trace form's entrypoints by option index: names never become option values.
  readonly entryPoints: readonly string[];
  // A host card's trace button → the request it traces.
  readonly traceRequests: ReadonlyMap<Element, TraceRequest>;
  // Counts traces asked for and graphs shown: only the latest trace's answer is shown.
  readonly traceRun: number;
  readonly view: Viewport;
  readonly pointers: ReadonlyMap<number, Point>;
  readonly pressedAt: Point | undefined;
  readonly dragged: boolean;
};

// The one mutable holder (see eslint.config.js); it only ever gets new values.
type Ref = { current: State };

const noGraph: GraphJSON = { nodes: [], edges: [] };

const initialState: State = {
  graph: noGraph,
  nodeIds: new Map(),
  entryPoints: [],
  traceRequests: new Map(),
  traceRun: 0,
  view: { x: 0, y: 0, scale: 1 },
  pointers: new Map(),
  pressedAt: undefined,
  dragged: false,
};

const mount = (page: Page): Promise<void> => {
  const state: Ref = { current: initialState };
  selectOnClickOrKey(page, state);
  zoomOnWheel(page, state);
  panAndPinchOnPointers(page, state);
  switchTabsOnClickOrKey(page);
  traceOnSubmit(page, state);
  traceWayOnClick(page, state);
  page.sheetHandle.addEventListener("click", () => {
    toggleExpanded(page.sheetHandle); // the style sheet sizes the sheet by it
  });
  page.refresh.addEventListener("click", () => {
    load(page, state);
  });
  return load(page, state);
};

// Tabs and panes are the page's own (index.html), never Traefik's.
const switchTabsOnClickOrKey = (page: Page): void => {
  page.tabs.addEventListener("click", (event) => {
    const chosen = event.target instanceof Element ? event.target.closest("[role=tab]") : null;
    if (chosen === null) return;
    selectTab(page, chosen);
  });
  page.tabs.addEventListener("keydown", (event) => {
    const next = tabMovedTo([...page.tabs.querySelectorAll<HTMLElement>("[role=tab]")], event);
    if (next === undefined) return;
    event.preventDefault(); // Home and End would scroll the page
    selectTab(page, next);
    next.focus();
  });
};

const tabMovedTo = (tabs: readonly HTMLElement[], event: KeyboardEvent): HTMLElement | undefined => {
  const index = tabAfter(tabs.length, tabs.findIndex((tab) => tab === event.target), event.key);
  return index === undefined ? undefined : tabs[index];
};

const toggleExpanded = (button: HTMLElement): void => {
  button.setAttribute("aria-expanded", String(button.getAttribute("aria-expanded") !== "true"));
};

// One tab selected and reachable with Tab, its pane the only one shown.
const selectTab = (page: Page, chosen: Element): void => {
  page.tabs.querySelectorAll("[role=tab]").forEach((tab) => {
    const isChosen = tab === chosen;
    tab.setAttribute("aria-selected", String(isChosen));
    tab.setAttribute("tabindex", isChosen ? "0" : "-1");
    const pane = page.tabs.ownerDocument.getElementById(tab.getAttribute("aria-controls") ?? "");
    pane?.toggleAttribute("hidden", !isChosen);
  });
};

// One load at a time (refresh disabled while loading), so a slower earlier
// response cannot overwrite a newer one.
const load = async (page: Page, state: Ref): Promise<void> => {
  page.status.textContent = "Loading…"; // set synchronously, before the first await
  page.refresh.disabled = true;
  const graph = await fetchGraph("/api/graph").catch(reportFailure);
  page.refresh.disabled = false;
  show(page, state, graph ?? noGraph); // old data must not pass for current
  page.status.textContent = graph === undefined ? "Routing data unavailable" : summary(graph);
};

const show = (page: Page, state: Ref, graph: GraphJSON): void => {
  const drawn = scene(graph);
  const nodeIds = draw(page, drawn);
  renderFindings(page.findings, findingItems(graph));
  const traceRequests = renderHosts(page.hosts, graph, exposure(graph));
  renderLanes(page.lanes, graph, lanes(graph));
  renderDetails(page, undefined); // the selected node may be gone
  renderTrace(page, graph, undefined); // a trace of old data must not pass for current
  page.traceStatus.textContent = "";
  page.traceButton.disabled = false; // a trace still on its way is dropped
  const entryPoints = renderEntryPoints(page, state, graph);
  state.current = { ...state.current, graph, nodeIds, entryPoints, traceRequests, traceRun: state.current.traceRun + 1 };
  setView(page, state, fit(drawn.bounds, sizeOf(page.drawing)));
};

// Measured like the pointers (pointOf), so fit and gestures share one box.
const sizeOf = (element: Element): { readonly width: number; readonly height: number } => {
  const area = element.getBoundingClientRect();
  return { width: area.width, height: area.height };
};

const setView = (page: Page, state: Ref, view: Viewport): void => {
  state.current = { ...state.current, view };
  page.viewport.setAttribute("transform", transformOf(view));
};

const draw = (page: Page, drawn: Scene): ReadonlyMap<Element, string> => {
  const document = page.drawing.ownerDocument;
  const nodes = drawn.nodes.map((node) => [nodeElement(document, node), node.id] as const);
  page.edges.replaceChildren(...drawn.edges.flatMap((edge) => edgeElements(document, edge)));
  page.nodes.replaceChildren(...nodes.map(([element]) => element));
  return new Map(nodes);
};

// A button for assistive technology and the keyboard; the name only as text.
const nodeElement = (document: Document, node: SceneNode): SVGElement => {
  const element = svgElement(document, "g", {
    class: ["node", ...node.classes].join(" "),
    transform: `translate(${String(node.position.x)} ${String(node.position.y)})`,
    tabindex: "0",
    role: "button",
    "aria-label": node.name,
  });
  element.append(...node.parts.map((part) => partElement(document, part)));
  return element;
};

const partElement = (document: Document, part: Part): SVGElement => {
  const element = svgElement(document, part.tag, part.attributes);
  element.textContent = part.text ?? null;
  return element;
};

// The arrowhead marks the way traffic flows; a label names what the edge is.
const edgeElements = (document: Document, edge: SceneEdge): readonly SVGElement[] => [
  svgElement(document, "path", { class: ["edge", ...edge.classes].join(" "), d: edge.path, "marker-end": "url(#arrow)" }),
  ...(edge.label === undefined ? [] : [edgeLabel(document, edge.label)]),
];

const edgeLabel = (document: Document, label: NonNullable<SceneEdge["label"]>): SVGElement => {
  const element = svgElement(document, "text", {
    class: ["edge-label", ...label.classes].join(" "),
    x: String(label.position.x),
    y: String(label.position.y),
  });
  element.textContent = label.text;
  return element;
};

const svgElement = (document: Document, tag: string, attributes: Readonly<Record<string, string>>): SVGElement => {
  const element = document.createElementNS("http://www.w3.org/2000/svg", tag);
  Object.entries(attributes).forEach(([name, value]) => {
    element.setAttribute(name, value);
  });
  return element;
};

// Bound once, on the drawing: a click or Enter/Space on a node shows its
// details; on the background or an edge it hides them. A drag is no click.
const selectOnClickOrKey = (page: Page, state: Ref): void => {
  page.drawing.addEventListener("click", (event) => {
    if (state.current.dragged) return;
    select(page, state, event.target);
  });
  page.drawing.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault(); // Space would scroll the page
    select(page, state, event.target);
  });
};

const select = (page: Page, state: Ref, target: EventTarget | null): void => {
  const node = target instanceof Element ? target.closest(".node") : null;
  const id = node === null ? undefined : state.current.nodeIds.get(node);
  renderDetails(page, id === undefined ? undefined : nodeDetails(state.current.graph, id));
};

const zoomOnWheel = (page: Page, state: Ref): void => {
  page.drawing.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault(); // the wheel zooms the graph, not the page
      setView(page, state, zoomAt(state.current.view, pointOf(page, event), wheelFactor(event)));
    },
    { passive: false },
  );
};

const panAndPinchOnPointers = (page: Page, state: Ref): void => {
  page.drawing.addEventListener("pointerdown", (event) => {
    press(state, event.pointerId, pointOf(page, event));
  });
  page.drawing.addEventListener("pointermove", (event) => {
    move(page, state, event);
  });
  ["pointerup", "pointercancel"].forEach((type) => {
    page.drawing.addEventListener(type, (event) => {
      if (!(event instanceof PointerEvent)) return;
      release(state, event.pointerId);
    });
  });
};

const press = (state: Ref, pointerId: number, point: Point): void => {
  const pointers = new Map([...state.current.pointers, [pointerId, point]]);
  state.current = { ...state.current, pointers, pressedAt: point, dragged: false };
};

// Captured only once it is a drag, so a plain click still reaches the node.
const move = (page: Page, state: Ref, event: PointerEvent): void => {
  const before = state.current.pointers;
  if (!before.has(event.pointerId)) return;
  const point = pointOf(page, event);
  const after = new Map([...before, [event.pointerId, point]]);
  const dragged = state.current.dragged || isDrag(state.current.pressedAt, point);
  state.current = { ...state.current, pointers: after, dragged };
  if (!dragged) return;
  page.drawing.setPointerCapture(event.pointerId);
  setView(page, state, follow(state.current.view, [...before.values()], [...after.values()]));
};

// A hand on a mouse or a finger on glass wobbles a little during a click.
const dragThreshold = 4;

const isDrag = (pressedAt: Point | undefined, point: Point): boolean =>
  pressedAt !== undefined && Math.hypot(point.x - pressedAt.x, point.y - pressedAt.y) > dragThreshold;

const release = (state: Ref, pointerId: number): void => {
  const pointers = new Map([...state.current.pointers].filter(([id]) => id !== pointerId));
  state.current = { ...state.current, pointers };
};

const pointOf = (page: Page, event: MouseEvent): Point => {
  const area = page.drawing.getBoundingClientRect();
  return { x: event.clientX - area.left, y: event.clientY - area.top };
};

// Text only: the details are Traefik's names and messages.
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
const levelNames: Readonly<Record<Level, string>> = { error: "Error", warning: "Warning", note: "Note" };

const renderFindings = (list: HTMLElement, items: readonly FindingItem[]): void => {
  list.replaceChildren(...items.map((item) => findingElement(list.ownerDocument, item)));
};

const findingElement = (document: Document, item: FindingItem): HTMLElement =>
  classed(
    parentElement(document, "li", [
      textElement(document, "strong", `${item.level === undefined ? "" : levelNames[item.level]} ${item.title}`.trim()),
      textElement(document, "code", item.subject),
      textElement(document, "p", item.detail),
    ]),
    ["finding", ...(item.level === undefined ? [] : [`level-${item.level}`])],
  );

// Each drawn trace button with the request it traces.
type TraceButtons = readonly (readonly [Element, TraceRequest])[];

const renderHosts = (container: HTMLElement, graph: GraphJSON, cards: readonly HostCard[]): ReadonlyMap<Element, TraceRequest> => {
  const drawn = cards.map((card) => hostElement(container.ownerDocument, graph, card));
  container.replaceChildren(...drawn.map(([element]) => element));
  return new Map(drawn.flatMap(([, buttons]) => buttons));
};

const hostElement = (document: Document, graph: GraphJSON, card: HostCard): readonly [HTMLElement, TraceButtons] => {
  const ways = card.ways.map((way) => wayElement(document, graph, { host: card.host, way }));
  const element = classed(
    parentElement(document, "section", [textElement(document, "h3", card.host), ...ways.map(([way]) => way)]),
    ["host-card", ...(card.risk === undefined ? [] : [`risk-${card.risk}`])],
  );
  return [element, ways.flatMap(([, buttons]) => buttons)];
};

// Its entrypoint and paths, then its gates (the entrypoint's first, then the
// router's), then a button to trace it if it can be.
const wayElement = (document: Document, graph: GraphJSON, listed: { readonly host: string; readonly way: Way }): readonly [HTMLElement, TraceButtons] => {
  const request = traceRequestOf(graph, listed.host, listed.way);
  const button = request === undefined ? undefined : traceButton(document, listed.host, request);
  const element = classed(
    parentElement(document, "div", [
      textElement(document, "span", wayText(listed.way)),
      chipsElement(document, graph, listed.way.row),
      ...(button === undefined ? [] : [button]),
    ]),
    ["via"],
  );
  return [element, button === undefined || request === undefined ? [] : [[button, request]]];
};

const traceButton = (document: Document, host: string, request: TraceRequest): HTMLElement => {
  const button = textElement(document, "button", "Trace");
  button.setAttribute("type", "button");
  button.setAttribute("aria-label", `Trace ${host} on ${request.entryPoint}`);
  return button;
};

const traceWayOnClick = (page: Page, state: Ref): void => {
  page.hosts.addEventListener("click", (event) => {
    const button = event.target instanceof Element ? event.target.closest("button") : null;
    const request = button === null ? undefined : state.current.traceRequests.get(button);
    if (request === undefined) return;
    fillTrace(page, state, request);
  });
};

// Fills the trace form; runs it when the URL is exact, else leaves it for the user to finish.
const fillTrace = (page: Page, state: Ref, request: TraceRequest): void => {
  selectTab(page, page.traceTab);
  page.traceEntryPoint.selectedIndex = state.current.entryPoints.indexOf(request.entryPoint);
  page.traceURL.value = request.url;
  if (request.complete) {
    trace(page, state);
    return;
  }
  page.traceURL.focus();
};

const chipsElement = (document: Document, graph: GraphJSON, row: Row): HTMLElement =>
  chipList(document, [...entryPointGates(graph, row), ...gates(graph, row)]);

const chipList = (document: Document, all: readonly Gate[]): HTMLElement =>
  classed(parentElement(document, "span", all.map((gate) => chipElement(document, gate))), ["chips"]);

// The entrypoints a URL can be traced on, keeping the one chosen if it is still there.
const renderEntryPoints = (page: Page, state: Ref, graph: GraphJSON): readonly string[] => {
  const chosen = chosenEntryPoint(page, state);
  const entryPoints = graph.nodes.filter((node) => node.kind === "entrypoint");
  const options = entryPoints.map((node) => {
    const option = textElement(page.traceEntryPoint.ownerDocument, "option", `${entryPointTitle(node)} (${zoneText(node)})`);
    option.toggleAttribute("selected", node.name === chosen);
    return option;
  });
  page.traceEntryPoint.replaceChildren(...options);
  return entryPoints.map((node) => node.name);
};

const chosenEntryPoint = (page: Page, state: Ref): string | undefined =>
  state.current.entryPoints[page.traceEntryPoint.selectedIndex];

const traceOnSubmit = (page: Page, state: Ref): void => {
  page.traceForm.addEventListener("submit", (event) => {
    event.preventDefault(); // the page traces itself; the CSP forbids submitting forms
    trace(page, state);
  });
};

// The latest trace wins: a host card can start one while another is on its
// way, so a slower earlier answer, or one for a graph since replaced, is dropped.
const trace = async (page: Page, state: Ref): Promise<void> => {
  const query = new URLSearchParams({ entrypoint: chosenEntryPoint(page, state) ?? "", url: page.traceURL.value });
  const run = state.current.traceRun + 1;
  state.current = { ...state.current, traceRun: run };
  page.traceStatus.textContent = "Tracing…";
  page.traceButton.disabled = true;
  const traced = await fetchTrace(`/api/trace?${query.toString()}`);
  if (state.current.traceRun !== run) return;
  page.traceButton.disabled = false;
  renderTrace(page, state.current.graph, typeof traced === "string" ? undefined : traced);
  page.traceStatus.textContent = typeof traced === "string" ? traced : "";
};

// The trace, or why there is none; the console says more, for debugging.
const fetchTrace = (url: string): Promise<TraceJSON | string> =>
  fetch(url)
    .then(traceOrFailure)
    .catch((reason: unknown) => failed(String(reason), undefined));

const traceOrFailure = async (response: Response): Promise<TraceJSON | string> => {
  if (!response.ok) return failed(`HTTP ${String(response.status)}`, response.status);
  return parseTraceJSON(await response.json()) ?? failed("unexpected shape of the trace JSON", undefined);
};

const failed = (reason: string, status: number | undefined): string => {
  console.warn(`Trace failed: ${reason}`);
  return traceFailureText(status);
};

const renderTrace = (page: Page, graph: GraphJSON, traced: TraceJSON | undefined): void => {
  const document = page.traceResult.ownerDocument;
  page.traceResult.replaceChildren(...(traced?.hops ?? []).map((hop) => hopElement(document, graph, hop)));
};

// A hop as its verdict, coloured as the graph draws its router, then its path and notes.
const hopElement = (document: Document, graph: GraphJSON, hop: HopJSON): HTMLElement => {
  const risk = hopRisk(graph, hop);
  return classed(
    parentElement(document, "section", [
      classed(textElement(document, "p", verdictOf(hop)), ["verdict"]),
      classed(parentElement(document, "ol", pathOf(graph, hop).map((step) => stepElement(document, step))), ["path"]),
      ...hopNotes(hop).map((note) => textElement(document, "small", note)),
    ]),
    ["hop", ...(risk === undefined ? [] : [`risk-${risk}`])],
  );
};

const stepElement = (document: Document, step: Step): HTMLElement =>
  classed(
    parentElement(document, "li", [
      textElement(document, "span", step.label),
      chipList(document, step.gates),
      ...step.details.map((detail) => textElement(document, "small", detail)),
    ]),
    ["step"],
  );

const renderLanes = (pane: HTMLElement, graph: GraphJSON, all: readonly Lane[]): void => {
  pane.replaceChildren(...all.map((lane) => laneElement(pane.ownerDocument, graph, lane)));
};

const laneElement = (document: Document, graph: GraphJSON, lane: Lane): HTMLElement =>
  classed(
    parentElement(document, "section", [
      parentElement(document, "h3", [
        document.createTextNode(entryPointTitle(lane.entryPoint)),
        textElement(document, "span", zoneText(lane.entryPoint)),
      ]),
      ...lane.routes.map((route) => routeElement(document, graph, route)),
    ]),
    ["lane"],
  );

// Priority, rule (or the name when there is none), gates, then notes.
const routeElement = (document: Document, graph: GraphJSON, route: Route): HTMLElement =>
  classed(
    parentElement(document, "div", [
      classed(textElement(document, "span", route.router.priority ?? ""), ["priority"]),
      textElement(document, "code", route.router.rule ?? route.router.name),
      chipsElement(document, graph, route.row),
      ...routeNotes(route).map((note) => textElement(document, "small", note)),
    ]),
    ["route", ...(route.row.depth > 0 ? ["child"] : []), ...(route.router.status === "disabled" ? ["disabled"] : [])],
  );

const chipElement = (document: Document, gate: Gate): HTMLElement =>
  classed(
    parentElement(document, "span", [
      document.createTextNode(gate.label),
      ...(gate.classes.includes("ep") ? [textElement(document, "small", "ep")] : []),
    ]),
    ["chip", ...gate.classes],
  );

const parentElement = <K extends keyof HTMLElementTagNameMap>(
  document: Document,
  tag: K,
  children: readonly Node[],
): HTMLElementTagNameMap[K] => {
  const element = document.createElement(tag);
  element.replaceChildren(...children);
  return element;
};

// Classes only from known values (gates, risks, levels), never Traefik's strings.
const classed = <E extends Element>(element: E, classes: readonly string[]): E => {
  element.setAttribute("class", classes.join(" "));
  return element;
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

const summary = (graph: GraphJSON): string =>
  `Loaded ${String(graph.nodes.length)} nodes, ${String(graph.edges.length)} edges`;

const start = (page: Page | undefined): Promise<void> => (page === undefined ? Promise.resolve() : mount(page));

start(findPage(document));
