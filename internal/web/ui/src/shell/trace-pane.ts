// The Trace pane: the form, the request to the API and its answer.
import { noSelection, selectTrace } from "../graph/selection.ts";
import { entryPointOptionText } from "../model/entrypoints.ts";
import type { GraphJSON } from "../model/graph.ts";
import { entryPointsByZone } from "../model/rows.ts";
import { type HopJSON, parseTraceJSON, type TraceJSON } from "../model/trace-json.ts";
import {
  hopNotes,
  hopTone,
  pathOf,
  type Step,
  traceFailureText,
  traceSummary,
  type TraceRequest,
  verdictOf,
} from "../trace/trace.ts";
import { chipList, classed, parentElement, textElement } from "./dom.ts";
import { lightAndFocus } from "./drawing.ts";
import type { Page } from "./page.ts";
import { selectTab } from "./panes.ts";
import { type Answer, isOk, type Source } from "./source.ts";
import type { Ref } from "./state.ts";

export const traceWayOnClick = (page: Page, state: Ref): void => {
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

// As its card's first Trace button would.
export const traceSelectedHost = (page: Page, state: Ref): void => {
  const host = state.current.selection.hosts[0];
  const card = [...state.current.hostCards].find(([, name]) => name === host)?.[0];
  const request = [...state.current.traceRequests].find(([button]) => card?.contains(button) === true)?.[1];
  if (request === undefined) return;
  fillTrace(page, state, request);
};

// The entrypoints a URL can be traced on, keeping the one chosen if it is still there.
export const renderEntryPoints = (page: Page, state: Ref, graph: GraphJSON): readonly string[] => {
  const chosen = chosenEntryPoint(page, state);
  const entryPoints = entryPointsByZone(graph);
  const options = entryPoints.map((node) => {
    const option = textElement(page.traceEntryPoint.ownerDocument, "option", entryPointOptionText(node));
    option.toggleAttribute("selected", node.name === chosen);
    return option;
  });
  page.traceEntryPoint.replaceChildren(...options);
  return entryPoints.map((node) => node.name);
};

const chosenEntryPoint = (page: Page, state: Ref): string | undefined =>
  state.current.entryPoints[page.traceEntryPoint.selectedIndex];

export const traceOnSubmit = (page: Page, state: Ref): void => {
  page.traceForm.addEventListener("submit", (event) => {
    event.preventDefault(); // the page traces itself; the CSP forbids submitting forms
    trace(page, state);
  });
};

// The latest trace wins: a host card can start one while another is on its
// way, so a slower earlier answer, or one for a graph since replaced, is dropped.
const trace = async (page: Page, state: Ref): Promise<void> => {
  const run = state.current.traceRun + 1;
  state.current = { ...state.current, traceRun: run };
  page.traceStatus.textContent = "Tracing…";
  page.traceButton.disabled = true;
  const traced = await fetchTrace(state.current.source, chosenEntryPoint(page, state) ?? "", page.traceURL.value);
  if (state.current.traceRun !== run) return;
  page.traceButton.disabled = false;
  const failure = typeof traced === "string";
  renderTrace(page, state.current.model.graph, failure ? undefined : traced);
  page.traceStatus.textContent = failure ? traced : traceSummary(state.current.model.graph, traced.hops);
  lightAndFocus(page, state, failure ? noSelection : selectTrace(traced));
};

// The trace, or why there is none; the console says more, for debugging.
const fetchTrace = (source: Source, entryPoint: string, url: string): Promise<TraceJSON | string> =>
  source
    .trace(entryPoint, url)
    .then(traceOrFailure)
    .catch((reason: unknown) => failed(String(reason), undefined));

const traceOrFailure = (answer: Answer): TraceJSON | string => {
  if (!isOk(answer)) return failed(`HTTP ${String(answer.status)}`, answer.status);
  return parseTraceJSON(JSON.parse(answer.body)) ?? failed("unexpected shape of the trace JSON", undefined);
};

const failed = (reason: string, status: number | undefined): string => {
  console.warn(`Trace failed: ${reason}`);
  return traceFailureText(status);
};

export const renderTrace = (page: Page, graph: GraphJSON, traced: TraceJSON | undefined): void => {
  const document = page.traceResult.ownerDocument;
  page.traceResult.replaceChildren(...(traced?.hops ?? []).map((hop) => hopElement(document, graph, hop)));
};

// A hop as its verdict, coloured as the graph draws its router, then its path and notes.
const hopElement = (document: Document, graph: GraphJSON, hop: HopJSON): HTMLElement => {
  const tone = hopTone(graph, hop);
  return classed(
    parentElement(document, "section", [
      classed(textElement(document, "p", verdictOf(graph, hop)), ["verdict"]),
      classed(parentElement(document, "ol", pathOf(graph, hop).map((step) => stepElement(document, step))), ["path"]),
      ...hopNotes(graph, hop).map((note) => textElement(document, "small", note)),
    ]),
    ["hop", ...(tone === undefined ? [] : [`tone-${tone}`])],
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
