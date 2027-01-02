// The imperative shell of the UI: DOM and network access live only in the
// shell modules. This one loads the graph and wires the page up.
import { findingItems } from "../exposure/findings.ts";
import { type Summary, summary } from "../exposure/summary.ts";
import { drawnEntryPoints } from "../graph/drawn-entrypoints.ts";
import { scene } from "../graph/scene.ts";
import { noSelection } from "../graph/selection.ts";
import { lanes } from "../lanes/lanes.ts";
import { type GraphJSON, parseGraphJSON } from "../model/graph.ts";
import { type Model, modelOf } from "../model/model.ts";
import { aboutOnClick, showBrowserDemo } from "./about.ts";
import { textElement } from "./dom.ts";
import { applyFilter, draw, light, revealOnFocus, selectOnClickOrKey, selectOnPanelPick } from "./drawing.ts";
import { bindSectionBar, renderFindings, renderHosts } from "./exposure-pane.ts";
import { showVersion } from "./footer.ts";
import { filterOnInput, followStoredTheme, helpOnClick, themeOnClick } from "./header.ts";
import { legendOnClick } from "./legend.ts";
import { renderLanes } from "./lanes-pane.ts";
import { findPage, type Page } from "./page.ts";
import { resizeSheetOnTapOrDrag, switchTabsOnClickOrKey } from "./panes.ts";
import { actOnKeys } from "./shortcuts.ts";
import { showSnapshotButton, loadSnapshotOnClick } from "./snapshot-pane.ts";
import { type Answer, fetchText, isOk, loadWasm, type Source, wasmSource } from "./source.ts";
import { initialState, noGraph, type PanelElements, type Ref } from "./state.ts";
import { renderEntryPoints, renderTrace, traceOnSubmit, traceWayOnClick } from "./trace-pane.ts";
import { closeSuggestions, suggestOnURLField } from "./trace-suggestions.ts";
import { fitToWindow, panAndPinchOnPointers, refitIfUntouched, refitOnResize, zoomOnWheel } from "./view.ts";

const bindGraph = (page: Page, state: Ref): void => {
  selectOnClickOrKey(page, state);
  revealOnFocus(page, state);
  zoomOnWheel(page, state);
  refitOnResize(page, state);
  panAndPinchOnPointers(page, state);
  legendOnClick(page);
};

// The panel's tabs, its section bar and, on a phone, its sheet: a tap on the sheet gives the graph a new room.
const bindPanel = (page: Page, state: Ref): void => {
  switchTabsOnClickOrKey(page);
  resizeSheetOnTapOrDrag(page, () => {
    refitIfUntouched(page, state);
  });
  bindSectionBar(page);
};

const mount = (page: Page): Promise<void> => {
  const state: Ref = { current: initialState };
  bindGraph(page, state);
  selectOnPanelPick(page, state);
  traceOnSubmit(page, state);
  traceWayOnClick(page, state);
  suggestOnURLField(page, state);
  filterOnInput(page, state);
  actOnKeys(page, state);
  helpOnClick(page);
  aboutOnClick(page);
  themeOnClick(page);
  followStoredTheme(page);
  bindPanel(page, state);
  page.refresh.addEventListener("click", () => {
    load(page, state);
  });
  const wasmURL = document.querySelector<HTMLMetaElement>("meta[name=graefik-wasm]")?.content;
  return wasmURL === undefined ? loadOnly(page, state) : startWithWasm(page, state, wasmURL);
};

// Served by graefik: the graph and the version come from its API.
const loadOnly = async (page: Page, state: Ref): Promise<void> => {
  await Promise.all([load(page, state), showVersion(page)]);
};

const startWithWasm = async (page: Page, state: Ref, url: string): Promise<void> => {
  await useWasm(page, state, url).catch(reportFailure);
  const sampleURL = document.querySelector<HTMLMetaElement>("meta[name=graefik-sample]")?.content;
  if (sampleURL === undefined) {
    page.status.textContent = "Load a snapshot to see its routing";
    return;
  }
  await showSample(page, state, sampleURL);
};

// The sample is a snapshot the page ships; like a loaded one it is only held and handed to the module.
const showSample = async (page: Page, state: Ref, url: string): Promise<void> => {
  const snapshot = await fetchText(url).catch(reportFailure);
  state.current = { ...state.current, snapshot: snapshot ?? "" };
  await load(page, state);
};

// The page asked for the module: the UI answers from it, on a snapshot the visitor loads.
const useWasm = async (page: Page, state: Ref, url: string): Promise<void> => {
  const api = await loadWasm(url);
  state.current = { ...state.current, source: wasmSource(api, () => state.current.snapshot) };
  showSnapshotButton(page);
  showBrowserDemo(page);
  loadSnapshotOnClick(page, state, () => load(page, state));
};

// One load at a time (refresh disabled while loading), so a slower earlier
// response cannot overwrite a newer one.
const load = async (page: Page, state: Ref): Promise<boolean> => {
  page.status.textContent = "Loading…"; // set synchronously, before the first await
  page.refresh.disabled = true;
  const graph = await fetchGraph(state.current.source).catch(reportFailure);
  page.refresh.disabled = false;
  const model = graph === undefined ? noGraph : modelOf(graph);
  show(page, state, model); // old data must not pass for current
  page.status.replaceChildren(...(graph === undefined ? ["Routing data unavailable"] : summaryParts(summary(model))));
  return graph !== undefined;
};

// The alarm in strong, which the stylesheet makes red.
const summaryParts = (said: Summary): readonly (string | Node)[] => [
  said.lead,
  ...(said.alarm === "" ? [] : [textElement(document, "strong", said.alarm)]),
  said.tail,
];

const show = (page: Page, state: Ref, model: Model): void => {
  const drawn = scene(model);
  const drawnElements = draw(page, drawn);
  const panel = renderPanel(page, model);
  renderTrace(page, model, undefined); // a trace of old data must not pass for current
  page.traceStatus.textContent = "";
  page.traceButton.disabled = false; // a trace still on its way is dropped
  const entryPoints = renderEntryPoints(page, state, drawnEntryPoints(model, drawn));
  const traceRun = state.current.traceRun + 1;
  state.current = { ...state.current, model, drawn, ...drawnElements, ...panel, entryPoints, traceRun };
  closeSuggestions(page); // they were the old data's
  light(page, state, noSelection); // the selected boxes may be gone
  applyFilter(page, state, state.current.filter); // the cards and rows are new
  fitToWindow(page, state);
};

const renderPanel = (page: Page, model: Model): PanelElements => {
  const items = findingItems(model);
  const findingPicks = renderFindings(page.findings, model, items);
  page.findingCount.textContent = String(items.length);
  page.findings.hidden = items.length === 0;
  page.noFindings.hidden = items.length > 0;
  const hosts = renderHosts(page.hosts, model);
  const lanePicks = renderLanes(page.lanes, model, lanes(model));
  return { ...hosts, picks: new Map([...findingPicks, ...hosts.picks, ...lanePicks]) };
};

// fetchGraph rejects with the reason on any failure: network, HTTP status, or
// JSON that is invalid or not of the expected shape.
const fetchGraph = (source: Source): Promise<GraphJSON> =>
  source
    .graph()
    .then(okAnswer)
    .then((answer): unknown => JSON.parse(answer.body))
    .then(expectedShape);

const okAnswer = (answer: Answer): Answer | Promise<never> =>
  isOk(answer) ? answer : Promise.reject(new Error(`HTTP ${String(answer.status)}`));

const expectedShape = (json: unknown): GraphJSON | Promise<never> =>
  parseGraphJSON(json) ?? Promise.reject(new Error("unexpected shape of the graph JSON"));

// The page shows one generic message; the console says why, for debugging.
const reportFailure = (reason: unknown): undefined => {
  console.warn(`Routing data unavailable: ${String(reason)}`);
  return undefined;
};

const start = (page: Page | undefined): Promise<void> => (page === undefined ? Promise.resolve() : mount(page));

start(findPage(document));
