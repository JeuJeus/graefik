// The imperative shell of the UI: DOM and network access live only here.
import { type HostCard, type Way, wayText } from "../exposure/exposure.ts";
import { fadedKeys, type Filter, hiddenNote, type Kept, kept } from "../graph/filter.ts";
import { type FindingGroup, findingGroups, type FindingItem, findingItems, type Level, type Tone } from "../exposure/findings.ts";
import { entryPointTitle, zoneText } from "../model/entrypoints.ts";
import { entryPointGates, type Gate, gates } from "../model/gates.ts";
import { type GraphJSON, parseGraphJSON } from "../model/graph.ts";
import { type Action, actionFor, keyLabel, type Press, shortcuts } from "./keys.ts";
import { type Lane, lanes, type Route, routeNotes } from "../lanes/lanes.ts";
import { type Model, modelOf } from "../model/model.ts";
import type { Row } from "../model/rows.ts";
import { type Part, type Scene, scene, type SceneEdge, type SceneNode } from "../graph/scene.ts";
import { edgeKey, hostAfter, noSelection, selectDrawn, selectHosts, selectNode, selectRow, selectTrace, type Selection } from "../graph/selection.ts";
import { type Summary, summary } from "../exposure/summary.ts";
import { tabAfter } from "./tabs.ts";
import { type Theme, themeAfter, themeLabel, themeOf } from "./theme.ts";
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
} from "../trace/trace.ts";
import { boundsOf, fit, focus, follow, type Point, transformOf, type Viewport, wheelFactor, zoomAt } from "../graph/viewport.ts";

/** The page elements the UI works with. */
type Page = {
  readonly status: HTMLElement;
  readonly refresh: HTMLButtonElement;
  readonly search: HTMLInputElement;
  readonly findingsOnly: HTMLButtonElement;
  readonly theme: HTMLButtonElement;
  readonly themeName: HTMLElement;
  readonly helpButton: HTMLButtonElement;
  readonly help: HTMLDialogElement;
  readonly helpKeys: HTMLElement;
  readonly helpClose: HTMLButtonElement;
  readonly panel: HTMLElement;
  readonly exposureTab: HTMLElement;
  readonly lanesTab: HTMLElement;
  readonly drawing: SVGSVGElement;
  readonly viewport: SVGGElement;
  readonly edges: SVGGElement;
  readonly nodes: SVGGElement;
  readonly tabs: HTMLElement;
  readonly sheetHandle: HTMLButtonElement;
  readonly findings: HTMLElement;
  readonly hosts: HTMLElement;
  readonly hiddenNote: HTMLElement;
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
    ...findHeader(document),
    ...findHelp(document),
    panel: document.querySelector<HTMLElement>("#panel"),
    exposureTab: document.querySelector<HTMLElement>("#tab-exposure"),
    lanesTab: document.querySelector<HTMLElement>("#tab-lanes"),
    drawing: document.querySelector<SVGSVGElement>("#graph svg"),
    viewport: document.querySelector<SVGGElement>("#viewport"),
    edges: document.querySelector<SVGGElement>("#edges"),
    nodes: document.querySelector<SVGGElement>("#nodes"),
    tabs: document.querySelector<HTMLElement>("#panel [role=tablist]"),
    sheetHandle: document.querySelector<HTMLButtonElement>("#panel .sheet-handle"),
    ...findExposurePane(document),
    lanes: document.querySelector<HTMLElement>("#pane-lanes"),
    ...findTracePane(document),
  };
  return isComplete(candidates) ? candidates : undefined;
};

const findHeader = (document: Document) => ({
  status: document.querySelector<HTMLElement>("#status"),
  refresh: document.querySelector<HTMLButtonElement>("#refresh"),
  search: document.querySelector<HTMLInputElement>("#search"),
  findingsOnly: document.querySelector<HTMLButtonElement>("#findings-only"),
  theme: document.querySelector<HTMLButtonElement>("#theme"),
  themeName: document.querySelector<HTMLElement>("#theme-name"),
});

const findHelp = (document: Document) => ({
  helpButton: document.querySelector<HTMLButtonElement>("#help"),
  help: document.querySelector<HTMLDialogElement>("#help-dialog"),
  helpKeys: document.querySelector<HTMLElement>("#help-keys"),
  helpClose: document.querySelector<HTMLButtonElement>("#help-close"),
});

const findExposurePane = (document: Document) => ({
  findings: document.querySelector<HTMLElement>("#findings"),
  hosts: document.querySelector<HTMLElement>("#hosts"),
  hiddenNote: document.querySelector<HTMLElement>("#hidden-note"),
});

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
  readonly model: Model;
  readonly drawn: Scene;
  // Drawn node → its key, drawn edge or label → the keys of its ends, host
  // card → its host: Traefik's names, so they never go into the DOM.
  readonly nodeKeys: ReadonlyMap<Element, string>;
  readonly edgeEnds: ReadonlyMap<Element, SceneEdge["ends"]>;
  readonly hostCards: ReadonlyMap<Element, string>;
  // A panel button → what it selects in the graph, worked out when clicked.
  readonly picks: ReadonlyMap<Element, Choice>;
  // The trace form's entrypoints by option index: names never become option values.
  readonly entryPoints: readonly string[];
  // A host card's trace button → the request it traces.
  readonly traceRequests: ReadonlyMap<Element, TraceRequest>;
  // Counts traces asked for and graphs shown: only the latest trace's answer is shown.
  readonly traceRun: number;
  // What the search and findings-only keep; kept across refreshes.
  readonly filter: Filter;
  // The hosts and rows that filter keeps in the model shown.
  readonly shown: Kept;
  // What is lit and marked, for the keys that step from it.
  readonly selection: Selection;
  readonly view: Viewport;
  readonly pointers: ReadonlyMap<number, Point>;
  readonly pressedAt: Point | undefined;
  readonly dragged: boolean;
};

// The one mutable holder (see eslint.config.js); it only ever gets new values.
type Ref = { current: State };

const noGraph: Model = modelOf({ nodes: [], edges: [] });

const initialState: State = {
  model: noGraph,
  drawn: scene(noGraph.graph),
  nodeKeys: new Map(),
  edgeEnds: new Map(),
  hostCards: new Map(),
  picks: new Map(),
  entryPoints: [],
  traceRequests: new Map(),
  traceRun: 0,
  filter: { term: "", findingsOnly: false },
  shown: { hosts: new Set(), rows: new Set() },
  selection: noSelection,
  view: { x: 0, y: 0, scale: 1 },
  pointers: new Map(),
  pressedAt: undefined,
  dragged: false,
};

const mount = (page: Page): Promise<void> => {
  const state: Ref = { current: initialState };
  selectOnClickOrKey(page, state);
  selectOnPanelPick(page, state);
  zoomOnWheel(page, state);
  panAndPinchOnPointers(page, state);
  switchTabsOnClickOrKey(page);
  traceOnSubmit(page, state);
  traceWayOnClick(page, state);
  filterOnInput(page, state);
  actOnKeys(page, state);
  helpOnClick(page);
  themeOnClick(page);
  expandSheetOnClick(page);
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

const expandSheetOnClick = (page: Page): void => {
  page.sheetHandle.addEventListener("click", () => {
    toggleExpanded(page.sheetHandle); // the style sheet sizes the sheet by it
  });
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
  const model = graph === undefined ? noGraph : modelOf(graph);
  show(page, state, model); // old data must not pass for current
  page.status.replaceChildren(...(graph === undefined ? ["Routing data unavailable"] : summaryParts(summary(model))));
};

// The alarm in strong, which the stylesheet makes red.
const summaryParts = (said: Summary): readonly (string | Node)[] => [
  said.lead,
  ...(said.alarm === "" ? [] : [textElement(document, "strong", said.alarm)]),
  said.tail,
];

const show = (page: Page, state: Ref, model: Model): void => {
  const graph = model.graph;
  const drawn = scene(graph);
  const drawnElements = draw(page, drawn);
  const panel = renderPanel(page, model);
  renderTrace(page, graph, undefined); // a trace of old data must not pass for current
  page.traceStatus.textContent = "";
  page.traceButton.disabled = false; // a trace still on its way is dropped
  const entryPoints = renderEntryPoints(page, state, graph);
  const traceRun = state.current.traceRun + 1;
  state.current = { ...state.current, model, drawn, ...drawnElements, ...panel, entryPoints, traceRun };
  light(page, state, noSelection); // the selected boxes may be gone
  applyFilter(page, state, state.current.filter); // the cards and rows are new
  setView(page, state, fit(drawn.bounds, sizeOf(page.drawing)));
};

type PanelElements = Pick<State, "hostCards" | "picks" | "traceRequests">;

const renderPanel = (page: Page, model: Model): PanelElements => {
  const { graph, cards } = model;
  const findingPicks = renderFindings(page.findings, model, findingItems(graph));
  const hosts = renderHosts(page.hosts, graph, cards);
  const lanePicks = renderLanes(page.lanes, graph, lanes(graph));
  return { ...hosts, picks: new Map([...findingPicks, ...hosts.picks, ...lanePicks]) };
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

const draw = (page: Page, drawn: Scene): Pick<State, "nodeKeys" | "edgeEnds"> => {
  const document = page.drawing.ownerDocument;
  const nodes = drawn.nodes.map((node) => [nodeElement(document, node), node.key] as const);
  const edges = drawn.edges.flatMap((edge) => edgeElements(document, edge).map((element) => [element, edge.ends] as const));
  page.edges.replaceChildren(...edges.map(([element]) => element));
  page.nodes.replaceChildren(...nodes.map(([element]) => element));
  return { nodeKeys: new Map(nodes), edgeEnds: new Map(edges) };
};

// A button for assistive technology and the keyboard; the name only as text.
const nodeElement = (document: Document, node: SceneNode): SVGElement => {
  const element = svgElement(document, "g", {
    class: ["node", ...node.classes].join(" "),
    transform: `translate(${String(node.box.x)} ${String(node.box.y)})`,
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

// Bound once, on the drawing: a click or Enter/Space on a node selects it;
// on the background or an edge it clears the selection. A drag is no click.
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

// Selecting in the graph never moves the view: the box is where the user looks.
const select = (page: Page, state: Ref, target: EventTarget | null): void => {
  const node = target instanceof Element ? target.closest(".node") : null;
  const key = node === null ? undefined : state.current.nodeKeys.get(node);
  const selection = key === undefined ? noSelection : selectDrawn(state.current.model, key);
  light(page, state, selection);
  showFirstCard(page, state, selection);
};

// Lights the selected boxes and the edges their ways run along, dims the rest, and
// marks the selected hosts' cards. Classes are known values only.
const light = (page: Page, state: Ref, selection: Selection): void => {
  state.current = { ...state.current, selection };
  page.drawing.classList.toggle("has-selection", selection.lit.size > 0);
  state.current.nodeKeys.forEach((key, element) => {
    element.classList.toggle("lit", selection.lit.has(key));
  });
  state.current.edgeEnds.forEach((ends, element) => {
    element.classList.toggle("lit", selection.edges.has(edgeKey(...ends)));
  });
  state.current.hostCards.forEach((host, card) => {
    card.setAttribute("aria-current", String(selection.hosts.includes(host)));
  });
  noteHidden(page, state);
};

// A selected host whose card the filter hides is named, so the panel never shows nothing silently.
const noteHidden = (page: Page, state: Ref): void => {
  const note = hiddenNote(state.current.selection.hosts, state.current.shown);
  page.hiddenNote.textContent = note;
  page.hiddenNote.toggleAttribute("hidden", note === "");
};

const filterOnInput = (page: Page, state: Ref): void => {
  page.search.addEventListener("input", () => {
    applyFilter(page, state, { ...state.current.filter, term: page.search.value });
  });
  page.findingsOnly.addEventListener("click", () => {
    const findingsOnly = !state.current.filter.findingsOnly;
    page.findingsOnly.setAttribute("aria-pressed", String(findingsOnly));
    applyFilter(page, state, { ...state.current.filter, findingsOnly });
  });
};

// Hides the cards and fades the router rows the filter doesn't keep, with
// the edges into and out of them; the layout stays. Separate from the
// selection's dimming: both can apply.
const applyFilter = (page: Page, state: Ref, filter: Filter): void => {
  const shown = kept(state.current.model, filter);
  state.current = { ...state.current, filter, shown };
  const faded = fadedKeys(state.current.model, shown);
  state.current.nodeKeys.forEach((key, element) => {
    element.classList.toggle("filtered-out", faded.has(key));
  });
  state.current.edgeEnds.forEach((ends, element) => {
    element.classList.toggle("filtered-out", ends.some((key) => faded.has(key)));
  });
  state.current.hostCards.forEach((host, card) => {
    card.toggleAttribute("hidden", !shown.hosts.has(host));
  });
  noteHidden(page, state);
};

// The help lists the keys from the same table they work from.
const helpOnClick = (page: Page): void => {
  const document = page.helpKeys.ownerDocument;
  page.helpKeys.replaceChildren(
    ...shortcuts.flatMap((shortcut) => [
      parentElement(document, "dt", [textElement(document, "kbd", keyLabel(shortcut.key))]),
      textElement(document, "dd", shortcut.description),
    ]),
  );
  page.helpButton.addEventListener("click", () => {
    page.help.showModal();
  });
  page.helpClose.addEventListener("click", () => {
    page.help.close();
  });
};

// The theme is the root's data-theme, which the style sheet follows and
// stored-theme.ts sets from storage before the page is drawn.
const themeOnClick = (page: Page): void => {
  const root = page.theme.ownerDocument.documentElement;
  showTheme(page, themeOf(root.getAttribute("data-theme")));
  page.theme.addEventListener("click", () => {
    const theme = themeAfter(themeOf(root.getAttribute("data-theme")));
    showTheme(page, theme);
    keepTheme(theme); // after showing it: storage may be refused
  });
};

// Refused storage only means the theme lasts this visit.
const keepTheme = (theme: Theme): void => {
  try {
    localStorage.setItem(themeStorageKey, theme);
  } catch {
    return;
  }
};

const themeStorageKey = "graefik-theme"; // as in stored-theme.ts

const showTheme = (page: Page, theme: Theme): void => {
  page.theme.ownerDocument.documentElement.setAttribute("data-theme", theme);
  page.theme.setAttribute("aria-label", themeLabel(theme)); // phones show only the name
  page.themeName.textContent = theme;
};

// What each shortcut does; the table and the help are in keys.ts.
type KeyAction = (page: Page, state: Ref) => void;

const actOnKeys = (page: Page, state: Ref): void => {
  page.drawing.ownerDocument.addEventListener("keydown", (event) => {
    if (page.help.open) return; // the dialog has the keys; Escape closes it
    const action = actionFor(pressOf(event));
    if (action === undefined) return;
    event.preventDefault(); // "/" would open the browser's quick find
    keyActions[action](page, state);
  });
};

const keyActions: Readonly<Record<Action, KeyAction>> = {
  search: (page) => {
    (isSelected(page.traceTab) ? page.traceURL : page.search).focus();
  },
  clear: (page, state) => {
    clearFilterAndSelection(page, state);
  },
  // Through the buttons: a disabled refresh means a load is running.
  findings: (page) => {
    page.findingsOnly.click();
  },
  reload: (page) => {
    page.refresh.click();
  },
  theme: (page) => {
    page.theme.click();
  },
  exposure: (page) => {
    selectTab(page, page.exposureTab);
  },
  lanes: (page) => {
    selectTab(page, page.lanesTab);
  },
  traceTab: (page) => {
    selectTab(page, page.traceTab);
  },
  help: (page) => {
    page.help.showModal();
  },
  next: (page, state) => {
    stepHost(page, state, 1);
  },
  previous: (page, state) => {
    stepHost(page, state, -1);
  },
  trace: (page, state) => {
    traceSelectedHost(page, state);
  },
  fit: (page, state) => {
    setView(page, state, fit(state.current.drawn.bounds, sizeOf(page.drawing)));
  },
  zoomIn: (page, state) => {
    zoomAtMiddle(page, state, keyZoomFactor);
  },
  zoomOut: (page, state) => {
    zoomAtMiddle(page, state, 1 / keyZoomFactor);
  },
};

// A panel selection: the view follows; the card's name takes the focus, so
// Enter selects it again and Tab goes on to its ways.
const stepHost = (page: Page, state: Ref, step: number): void => {
  const shown = [...state.current.hostCards].filter(([, host]) => state.current.shown.hosts.has(host));
  const host = hostAfter(shown.map(([, name]) => name), state.current.selection.hosts, step);
  const name = shown.find(([, candidate]) => candidate === host)?.[0].querySelector<HTMLElement>("h3 button");
  if (host === undefined || name === undefined || name === null) return;
  selectTab(page, page.exposureTab);
  lightAndFocus(page, state, selectHosts(state.current.model, [host]));
  name.focus();
};

// As its card's first Trace button would.
const traceSelectedHost = (page: Page, state: Ref): void => {
  const host = state.current.selection.hosts[0];
  const card = [...state.current.hostCards].find(([, name]) => name === host)?.[0];
  const request = [...state.current.traceRequests].find(([button]) => card?.contains(button) === true)?.[1];
  if (request === undefined) return;
  fillTrace(page, state, request);
};

// One press zooms about as much as a few wheel notches.
const keyZoomFactor = 1.25;

const zoomAtMiddle = (page: Page, state: Ref, factor: number): void => {
  const size = sizeOf(page.drawing);
  setView(page, state, zoomAt(state.current.view, { x: size.width / 2, y: size.height / 2 }, factor));
};

const isSelected = (tab: Element): boolean => tab.getAttribute("aria-selected") === "true";

// Escape leaves the field typed into, so the next key is a shortcut again.
const clearFilterAndSelection = (page: Page, state: Ref): void => {
  page.search.value = "";
  leaveField(page.drawing.ownerDocument);
  applyFilter(page, state, { ...state.current.filter, term: "" });
  light(page, state, noSelection);
};

const pressOf = (event: KeyboardEvent): Press => ({
  key: event.key,
  modified: event.ctrlKey || event.altKey || event.metaKey,
  typing: isField(event.target),
});

const leaveField = (document: Document): void => {
  const focused = document.activeElement;
  if (!isField(focused)) return;
  focused.blur();
};

const isField = (target: EventTarget | null): target is HTMLElement =>
  target instanceof HTMLInputElement || target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement;

// The first selected card the filter shows; when it hides them all, the note saying so.
const showFirstCard = (page: Page, state: Ref, selection: Selection): void => {
  const first = [...state.current.hostCards].find(([, host]) => selection.hosts.includes(host) && state.current.shown.hosts.has(host));
  const target = first?.[0] ?? (page.hiddenNote.hidden ? undefined : page.hiddenNote);
  if (target === undefined) return;
  selectTab(page, page.exposureTab);
  target.scrollIntoView({ block: "nearest" });
};

// Bound once, on the panel: a host card's name, a finding or a route selects
// in the graph and brings the selection into view.
const selectOnPanelPick = (page: Page, state: Ref): void => {
  page.panel.addEventListener("click", (event) => {
    const button = event.target instanceof Element ? event.target.closest("button") : null;
    const pick = button === null ? undefined : state.current.picks.get(button);
    if (pick === undefined) return;
    lightAndFocus(page, state, pick(state.current.model));
  });
};

const lightAndFocus = (page: Page, state: Ref, selection: Selection): void => {
  light(page, state, selection);
  const boxes = state.current.drawn.nodes.filter((node) => selection.lit.has(node.key)).map((node) => node.box);
  if (boxes.length === 0) return;
  setView(page, state, focus(state.current.view, boundsOf(boxes), sizeOf(page.drawing)));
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
// No button held means its release went elsewhere (a context menu took it).
const move = (page: Page, state: Ref, event: PointerEvent): void => {
  if (isReleased(event)) {
    release(state, event.pointerId);
    return;
  }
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

const isReleased = (event: PointerEvent): boolean => event.buttons === 0;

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

// Traefik's names and messages are attacker-controllable: text only, never HTML.
const levelNames: Readonly<Record<Level, string>> = { error: "Error", warning: "Warning", note: "Note" };

// A panel button and what it selects in the graph shown.
type PanelPick = readonly [Element, Choice];
type Choice = (shown: Model) => Selection;

// Each finding's title is a button that selects its node.
// A kind found once is listed as it is; found more often, as one line with its count that opens to a pick per node.
const renderFindings = (list: HTMLElement, model: Model, items: readonly FindingItem[]): readonly PanelPick[] => {
  const drawn = findingGroups(model, items).map((group) => groupElement(list.ownerDocument, group));
  list.replaceChildren(...drawn.map(([element]) => element));
  return drawn.flatMap(([, picks]) => picks);
};

const groupElement = (document: Document, group: FindingGroup): readonly [HTMLElement, readonly PanelPick[]] => {
  const [only] = group.items;
  if (only !== undefined && group.items.length === 1) {
    const [element, pick] = findingElement(document, group.tone, only);
    return [element, [pick]];
  }
  const members = group.items.map((item) => memberElement(document, item));
  const summary = parentElement(document, "summary", [...levelWord(document, group.level), document.createTextNode(`${group.title} · ${String(group.items.length)}`)]);
  const details = parentElement(document, "details", [summary, parentElement(document, "ul", members.map(([element]) => element))]);
  return [toned(parentElement(document, "li", [details]), group.tone), members.map(([, pick]) => pick)];
};

// A member of a group: its node's name selects it.
const memberElement = (document: Document, item: FindingItem): readonly [HTMLElement, PanelPick] => {
  const button = pickButton(document, [textElement(document, "code", item.subject)]);
  return [parentElement(document, "li", [button, textElement(document, "p", item.detail)]), [button, (shown) => selectNode(shown, item.node)]];
};

// The bar and the level word show the finding's tone, the colour the graph gives its node.
const findingElement = (document: Document, tone: Tone | undefined, item: FindingItem): readonly [HTMLElement, PanelPick] => {
  const title = parentElement(document, "strong", [...levelWord(document, item.level), document.createTextNode(item.title)]);
  const button = pickButton(document, [title]);
  const element = toned(
    parentElement(document, "li", [button, textElement(document, "code", item.subject), textElement(document, "p", item.detail)]),
    tone,
  );
  return [element, [button, (shown) => selectNode(shown, item.node)]];
};

// The level word before a title, followed by its space; nothing for an unknown level.
const levelWord = (document: Document, level: Level | undefined): readonly Node[] =>
  level === undefined ? [] : [classed(textElement(document, "span", levelNames[level]), ["level"]), document.createTextNode(" ")];

const toned = (element: HTMLElement, tone: Tone | undefined): HTMLElement => classed(element, ["finding", ...(tone === undefined ? [] : [`tone-${tone}`])]);

const pickButton = (document: Document, children: readonly Node[]): HTMLButtonElement => {
  const button = classed(parentElement(document, "button", children), ["pick"]);
  button.setAttribute("type", "button");
  return button;
};

// Each drawn trace button with the request it traces.
type TraceButtons = readonly (readonly [Element, TraceRequest])[];

// A drawn host card, the pick its name is, and its trace buttons.
type DrawnHost = { readonly element: HTMLElement; readonly host: string; readonly pick: PanelPick; readonly traceButtons: TraceButtons };

const renderHosts = (container: HTMLElement, graph: GraphJSON, cards: readonly HostCard[]): PanelElements => {
  const drawn = cards.map((card) => hostElement(container.ownerDocument, graph, card));
  container.replaceChildren(...drawn.map((host) => host.element));
  return {
    hostCards: new Map(drawn.map((host) => [host.element, host.host])),
    picks: new Map(drawn.map((host) => host.pick)),
    traceRequests: new Map(drawn.flatMap((host) => host.traceButtons)),
  };
};

const hostElement = (document: Document, graph: GraphJSON, card: HostCard): DrawnHost => {
  const ways = card.ways.map((way) => wayElement(document, graph, { host: card.host, way }));
  const name = pickButton(document, [document.createTextNode(card.host)]);
  const element = classed(
    parentElement(document, "section", [parentElement(document, "h3", [name]), ...ways.map(([way]) => way)]),
    ["host-card", ...(card.risk === undefined ? [] : [`risk-${card.risk}`])],
  );
  const pick: PanelPick = [name, (shown) => selectHosts(shown, [card.host])];
  return { element, host: card.host, pick, traceButtons: ways.flatMap(([, buttons]) => buttons) };
};

// Its entrypoint and paths, then its gates (the entrypoint's first, then the
// router's), then a button to trace it if it can be.
const wayElement = (document: Document, graph: GraphJSON, listed: { readonly host: string; readonly way: Way }): readonly [HTMLElement, TraceButtons] => {
  const request = traceRequestOf(graph, listed.host, listed.way);
  const traced: TraceButtons = request === undefined ? [] : [[traceButton(document, listed.host, request), request]];
  const element = classed(
    parentElement(document, "div", [
      textElement(document, "span", wayText(listed.way)),
      chipsElement(document, graph, listed.way.row),
      ...traced.map(([button]) => button),
    ]),
    ["via"],
  );
  return [element, traced];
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
  renderTrace(page, state.current.model.graph, typeof traced === "string" ? undefined : traced);
  page.traceStatus.textContent = typeof traced === "string" ? traced : "";
  lightAndFocus(page, state, typeof traced === "string" ? noSelection : selectTrace(traced));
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

// Each route's rule is a button that selects its row.
const renderLanes = (pane: HTMLElement, graph: GraphJSON, all: readonly Lane[]): readonly PanelPick[] => {
  const drawn = all.map((lane) => laneElement(pane.ownerDocument, graph, lane));
  pane.replaceChildren(...drawn.map(([element]) => element));
  return drawn.flatMap(([, picks]) => picks);
};

const laneElement = (document: Document, graph: GraphJSON, lane: Lane): readonly [HTMLElement, readonly PanelPick[]] => {
  const routes = lane.routes.map((route) => routeElement(document, graph, route));
  const heading = parentElement(document, "h3", [
    document.createTextNode(entryPointTitle(lane.entryPoint)),
    textElement(document, "span", zoneText(lane.entryPoint)),
  ]);
  return [classed(parentElement(document, "section", [heading, ...routes.map(([route]) => route)]), ["lane"]), routes.map(([, pick]) => pick)];
};

// Priority, rule (or the name when there is none), gates, then notes.
const routeElement = (document: Document, graph: GraphJSON, route: Route): readonly [HTMLElement, PanelPick] => {
  const rule = pickButton(document, [textElement(document, "code", route.router.rule ?? route.router.name)]);
  const element = classed(
    parentElement(document, "div", [
      classed(textElement(document, "span", route.router.priority ?? ""), ["priority"]),
      rule,
      chipsElement(document, graph, route.row),
      ...routeNotes(route).map((note) => textElement(document, "small", note)),
    ]),
    ["route", ...(route.row.depth > 0 ? ["child"] : []), ...(route.router.status === "disabled" ? ["disabled"] : [])],
  );
  return [element, [rule, (shown) => selectRow(shown, route.row)]];
};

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

const start = (page: Page | undefined): Promise<void> => (page === undefined ? Promise.resolve() : mount(page));

start(findPage(document));
