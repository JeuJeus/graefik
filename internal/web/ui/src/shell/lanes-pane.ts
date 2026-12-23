// The Lanes pane: each entrypoint's routers in the order they are tried.
import { selectRow } from "../graph/selection.ts";
import { type Lane, type Route, priorityLabel, routeNotes } from "../lanes/lanes.ts";
import { entryPointTitle, zoneText } from "../model/entrypoints.ts";
import type { NodeJSON } from "../model/graph.ts";
import type { Lookups } from "../model/lookups.ts";
import { chipsElement, classed, parentElement, pickButton, textElement } from "./dom.ts";
import type { PanelPick } from "./state.ts";

// Each route's rule is a button that selects its row.
export const renderLanes = (pane: HTMLElement, lookups: Lookups, all: readonly Lane[]): readonly PanelPick[] => {
  const drawn = all.map((lane) => laneElement(pane.ownerDocument, lookups, lane));
  pane.replaceChildren(...(drawn.length === 0 ? [] : [priorityNote(pane.ownerDocument)]), ...drawn.map(([element]) => element));
  return drawn.flatMap(([, picks]) => picks);
};

const laneElement = (document: Document, lookups: Lookups, lane: Lane): readonly [HTMLElement, readonly PanelPick[]] => {
  const routes = lane.routes.map((route) => routeElement(document, lookups, route));
  const firstDisabled = lane.routes.findIndex((route) => route.router.status === "disabled");
  const heading = parentElement(document, "h3", [
    document.createTextNode(entryPointTitle(lane.entryPoint)),
    textElement(document, "span", zoneText(lane.entryPoint)),
  ]);
  return [classed(parentElement(document, "section", [
        heading,
        ...redirectNote(document, lane),
        ...routes.flatMap(([route], index) => [...headingsBefore(document, index, firstDisabled), route]),
      ]), ["lane"]), routes.map(([, pick]) => pick)];
};

// The Disabled heading before the first disabled route; the priority label over the first route, under any heading.
const headingsBefore = (document: Document, index: number, firstDisabled: number): readonly HTMLElement[] => [
  ...(index === firstDisabled ? [disabledHeading(document)] : []),
  ...(index === 0 ? [priorityHeading(document)] : []),
];

// Before any route: the entrypoint answers every request with this redirect.
const redirectNote = (document: Document, lane: Lane): readonly HTMLElement[] =>
  lane.redirectsTo === undefined ? [] : [classed(textElement(document, "p", `Redirects everything to ${lane.redirectsTo}`), ["redirect"])];

// Over the number column; each number already says "Priority" to a screen reader.
const priorityHeading = (document: Document): HTMLElement =>
  hiddenFromReaders(classed(textElement(document, "div", "Priority"), ["priority-heading"]));

// Routers Traefik is not using, apart from those it tries.
const disabledHeading = (document: Document): HTMLElement => classed(textElement(document, "h4", "Disabled"), ["disabled-heading"]);

// The number alone says nothing to a screen reader; the word is read, not shown.
// A shortened priority is only seen: what is read stays the exact number.
const priorityElement = (document: Document, router: NodeJSON): HTMLElement => {
  const priority = router.priority ?? "";
  const label = priorityLabel(priority);
  const parts =
    label === priority
      ? [onlyRead(document, "Priority "), document.createTextNode(priority)]
      : [onlyRead(document, `Priority ${priority}`), hiddenFromReaders(textElement(document, "span", label))];
  return classed(parentElement(document, "span", [...parts, ...ruleLengthTag(document, router)]), ["priority"]);
};

// The comma is only read, so the tag isn't heard as part of the number.
const ruleLengthTag = (document: Document, router: NodeJSON): readonly Node[] =>
  router.priorityIsRuleLength === true ? [onlyRead(document, ", "), textElement(document, "small", "rule length")] : [];

const onlyRead = (document: Document, text: string): HTMLElement => classed(textElement(document, "span", text), ["sr-only"]);

const hiddenFromReaders = (element: HTMLElement): HTMLElement => {
  element.setAttribute("aria-hidden", "true");
  return element;
};

// How to read a lane, and what its numbers are.
const priorityNote = (document: Document): HTMLElement =>
  classed(
    textElement(
      document,
      "p",
      "Traefik tries routers top to bottom, and the first match wins. The number is the router's priority. Unset, it's the rule's length.",
    ),
    ["priority-note"],
  );

// Priority, rule (or the name when there is none), gates, then notes.
const routeElement = (document: Document, lookups: Lookups, route: Route): readonly [HTMLElement, PanelPick] => {
  const rule = pickButton(document, [textElement(document, "code", route.router.rule ?? route.router.name)]);
  const element = classed(
    parentElement(document, "div", [
      priorityElement(document, route.router),
      rule,
      chipsElement(document, lookups, route.row),
      ...routeNotes(route).map((note) => textElement(document, "small", note)),
    ]),
    ["route", ...(route.row.depth > 0 ? ["child"] : []), ...(route.router.status === "disabled" ? ["disabled"] : [])],
  );
  return [element, [rule, (shown) => selectRow(shown, route.row)]];
};
