// The Exposure pane: host cards and findings.
import { type HostCard, type Way, wayText } from "../model/exposure.ts";
import { type FindingGroup, findingGroups, type FindingItem, type Level, type Tone } from "../exposure/findings.ts";
import { selectHosts, selectNode } from "../graph/selection.ts";
import type { GraphJSON } from "../model/graph.ts";
import type { Model } from "../model/model.ts";
import { type TraceRequest, traceRequestOf } from "../trace/trace.ts";
import { chipsElement, classed, parentElement, pickButton, textElement } from "./dom.ts";
import type { Page } from "./page.ts";
import type { PanelElements, PanelPick } from "./state.ts";

// Traefik's names and messages are attacker-controllable: text only, never HTML.
const levelNames: Readonly<Record<Level, string>> = { error: "Error", warning: "Warning", note: "Note" };

// The bar's buttons name the section they jump to (aria-controls, the page's own).
export const jumpOnSectionBar = (page: Page): void => {
  page.sectionBar.addEventListener("click", (event) => {
    const button = event.target instanceof Element ? event.target.closest("button") : null;
    const section = page.sectionBar.ownerDocument.getElementById(button?.getAttribute("aria-controls") ?? "");
    section?.scrollIntoView({ block: "start" });
  });
};

// Each finding's title is a button that selects its node.
// A kind found once is listed as it is; found more often, as one line with its count that opens to a pick per node.
export const renderFindings = (list: HTMLElement, model: Model, items: readonly FindingItem[]): readonly PanelPick[] => {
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
  const button = pickButton(document, [title, textElement(document, "code", item.subject)]);
  const element = toned(parentElement(document, "li", [button, textElement(document, "p", item.detail)]), tone);
  return [element, [button, (shown) => selectNode(shown, item.node)]];
};

// The level word before a title, followed by its space; nothing for an unknown level.
const levelWord = (document: Document, level: Level | undefined): readonly Node[] =>
  level === undefined ? [] : [classed(textElement(document, "span", levelNames[level]), ["level"]), document.createTextNode(" ")];

const toned = (element: HTMLElement, tone: Tone | undefined): HTMLElement => classed(element, ["finding", ...(tone === undefined ? [] : [`tone-${tone}`])]);

// Each drawn trace button with the request it traces.
type TraceButtons = readonly (readonly [Element, TraceRequest])[];

// A drawn host card, the pick its name is, and its trace buttons.
type DrawnHost = { readonly element: HTMLElement; readonly host: string; readonly pick: PanelPick; readonly traceButtons: TraceButtons };

export const renderHosts = (container: HTMLElement, graph: GraphJSON, cards: readonly HostCard[]): PanelElements => {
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
