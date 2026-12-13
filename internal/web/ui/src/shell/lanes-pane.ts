// The Lanes pane: each entrypoint's routers in the order they are tried.
import { selectRow } from "../graph/selection.ts";
import { type Lane, type Route, routeNotes } from "../lanes/lanes.ts";
import { entryPointTitle, zoneText } from "../model/entrypoints.ts";
import type { GraphJSON } from "../model/graph.ts";
import { chipsElement, classed, parentElement, pickButton, textElement } from "./dom.ts";
import type { PanelPick } from "./state.ts";

// Each route's rule is a button that selects its row.
export const renderLanes = (pane: HTMLElement, graph: GraphJSON, all: readonly Lane[]): readonly PanelPick[] => {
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

// The number alone says nothing to a screen reader; the word is read, not shown.
const priorityElement = (document: Document, priority: string | undefined): HTMLElement =>
  classed(
    parentElement(document, "span", [classed(textElement(document, "span", "Priority "), ["sr-only"]), document.createTextNode(priority ?? "")]),
    ["priority"],
  );

// Priority, rule (or the name when there is none), gates, then notes.
const routeElement = (document: Document, graph: GraphJSON, route: Route): readonly [HTMLElement, PanelPick] => {
  const rule = pickButton(document, [textElement(document, "code", route.router.rule ?? route.router.name)]);
  const element = classed(
    parentElement(document, "div", [
      priorityElement(document, route.router.priority),
      rule,
      chipsElement(document, graph, route.row),
      ...routeNotes(route).map((note) => textElement(document, "small", note)),
    ]),
    ["route", ...(route.row.depth > 0 ? ["child"] : []), ...(route.router.status === "disabled" ? ["disabled"] : [])],
  );
  return [element, [rule, (shown) => selectRow(shown, route.row)]];
};
