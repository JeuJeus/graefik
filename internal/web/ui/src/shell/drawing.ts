// The graph drawn as SVG: selecting in it, lighting the selection, fading what the filter leaves out.
import type { Band } from "../graph/bands.ts";
import { fadedKeys, type Filter, hiddenNote, kept } from "../graph/filter.ts";
import { helpBubbleRadius } from "../graph/help.ts";
import type { Scene, SceneNode } from "../graph/scene.ts";
import type { Part, SceneEdge } from "../graph/scene-types.ts";
import { baselineBelowMiddle } from "../graph/shapes.ts";
import { edgeKey, noSelection, selectDrawn, type Selection } from "../graph/selection.ts";
import { boundsOf, focus, reveal } from "../graph/viewport.ts";
import { openHelp } from "./help-tooltip.ts";
import type { Page } from "./page.ts";
import { selectTab } from "./panes.ts";
import type { Choice, Ref, State } from "./state.ts";
import { setView, sizeOf } from "./view.ts";

export const draw = (page: Page, drawn: Scene): Pick<State, "nodeKeys" | "edgeEnds"> => {
  const document = page.drawing.ownerDocument;
  const nodes = drawn.nodes.map((node) => [nodeElement(document, node), node.key] as const);
  const edges = drawn.edges.flatMap((edge) => edgeElements(document, edge).map((element) => [element, edge.ends] as const));
  page.bands.replaceChildren(...drawn.bands.map((band) => bandElement(document, band)));
  page.edges.replaceChildren(...edges.map(([element]) => element));
  // A box's help button follows it, so Tab reaches it next.
  page.nodes.replaceChildren(...drawn.nodes.flatMap((node, i) => [...nodes.slice(i, i + 1).map(([element]) => element), ...helpBubbles(document, node)]));
  return { nodeKeys: new Map(nodes), edgeEnds: new Map(edges) };
};

// Background only: assistive technology reads the entrypoint's zone from its box.
const bandElement = (document: Document, band: Band): SVGElement => {
  const element = svgElement(document, "g", {
    class: ["band", ...band.classes].join(" "),
    transform: `translate(${String(band.box.x)} ${String(band.box.y)})`,
    "aria-hidden": "true",
  });
  element.append(...band.parts.map((part) => partElement(document, part)));
  return element;
};

// A button for assistive technology and the keyboard; the name only as text.
const nodeElement = (document: Document, node: SceneNode): SVGElement => {
  const element = svgElement(document, "g", {
    class: ["node", ...node.classes].join(" "),
    transform: `translate(${String(node.box.x)} ${String(node.box.y)})`,
    tabindex: "0",
    role: "button",
    "aria-label": node.label,
    ...(node.description === undefined ? {} : { "aria-description": node.description }),
  });
  element.append(...node.parts.map((part) => partElement(document, part)));
  return element;
};

// A button of its own, outside the box's: buttons don't nest.
const helpBubbles = (document: Document, { name, help }: SceneNode): readonly SVGElement[] => {
  if (help === undefined) return [];
  const bubble = svgElement(document, "g", {
    class: "help-bubble",
    transform: `translate(${String(help.at.x)} ${String(help.at.y)})`,
    tabindex: "0",
    role: "button",
    "aria-label": `About ${name}`,
    "aria-haspopup": "dialog",
  });
  bubble.append(partElement(document, { tag: "circle", attributes: { r: String(helpBubbleRadius) } }), partElement(document, { tag: "text", attributes: { y: String(baselineBelowMiddle) }, text: "?" }));
  return [bubble];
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
export const selectOnClickOrKey = (page: Page, state: Ref): void => {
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

// SVG focus never scrolls: tabbing to a box beyond the edge pans it into view.
export const revealOnFocus = (page: Page, state: Ref): void => {
  page.drawing.addEventListener("focusin", (event) => {
    if (keepsView(page, event)) return;
    const node = event.target instanceof Element ? boxOf(event.target) : null;
    const key = node === null ? undefined : state.current.nodeKeys.get(node);
    const box = state.current.drawn.nodes.find((drawn) => drawn.key === key)?.box;
    if (box === undefined) return;
    setView(page, state, reveal(state.current.view, box, sizeOf(page.drawing)));
  });
};

// A help bubble follows the box it belongs to.
const boxOf = (target: Element): Element | null => target.closest(".node") ?? target.closest(".help-bubble")?.previousElementSibling ?? null;

// Focus coming back from a closing tooltip is no move of the user's, and a
// pressed help bubble would slide from under the pointer.
const keepsView = (page: Page, { target, relatedTarget }: FocusEvent): boolean =>
  (relatedTarget instanceof Node && page.nodeHelp.contains(relatedTarget)) ||
  (target instanceof Element && target.matches(".help-bubble:not(:focus-visible)"));

// Selecting in the graph never moves the view: the box is where the user looks.
const select = (page: Page, state: Ref, target: EventTarget | null): void => {
  const bubble = target instanceof Element ? target.closest(".help-bubble") : null;
  if (bubble !== null) {
    explain(page, state, bubble);
    return;
  }
  const node = target instanceof Element ? target.closest(".node") : null;
  const key = node === null ? undefined : state.current.nodeKeys.get(node);
  const selection = key === undefined ? noSelection : selectDrawn(state.current.model, key);
  light(page, state, selection);
  showFirstCard(page, state, selection);
};

const explain = (page: Page, state: Ref, bubble: Element): void => {
  const box = boxOf(bubble);
  const key = box === null ? undefined : state.current.nodeKeys.get(box);
  const help = state.current.drawn.nodes.find((node) => node.key === key)?.help;
  if (help === undefined) return;
  openHelp(page, bubble, help);
};

// Lights the selected boxes and the edges their ways run along, dims the rest, and
// marks the selected hosts' cards. Classes are known values only.
export const light = (page: Page, state: Ref, selection: Selection): void => {
  state.current = { ...state.current, selection };
  page.drawing.classList.toggle("has-selection", selection.lit.size > 0);
  state.current.nodeKeys.forEach((key, element) => {
    element.classList.toggle("lit", selection.lit.has(key));
    element.setAttribute("aria-pressed", String(selection.lit.has(key)));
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

// Hides the cards and fades the router rows the filter doesn't keep, with
// the edges into and out of them; the layout stays. Separate from the
// selection's dimming: both can apply.
export const applyFilter = (page: Page, state: Ref, filter: Filter): void => {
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
  page.hostCount.textContent = String([...state.current.hostCards.values()].filter((host) => shown.hosts.has(host)).length);
  noteHidden(page, state);
};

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
export const selectOnPanelPick = (page: Page, state: Ref): void => {
  page.panel.addEventListener("click", (event) => {
    const pick = pickClicked(page, state, event.target);
    if (pick === undefined) return;
    lightAndFocus(page, state, pick(state.current.model));
  });
};

// A button picks what it is for; a click elsewhere on a host card picks the host
// like its name, unless the click ended a drag over text.
const pickClicked = (page: Page, state: Ref, target: EventTarget | null): Choice | undefined => {
  const button = target instanceof Element ? target.closest("button") : null;
  const element = button ?? hostNameOf(target);
  return element === null || (button === null && hasTextSelected(page)) ? undefined : state.current.picks.get(element);
};

const hostNameOf = (target: EventTarget | null): Element | null =>
  target instanceof Element ? (target.closest(".host-card")?.querySelector("h3 button") ?? null) : null;

const hasTextSelected = (page: Page): boolean => page.panel.ownerDocument.getSelection()?.isCollapsed === false;

export const lightAndFocus = (page: Page, state: Ref, selection: Selection): void => {
  light(page, state, selection);
  const boxes = state.current.drawn.nodes.filter((node) => selection.lit.has(node.key)).map((node) => node.box);
  if (boxes.length === 0) return;
  setView(page, state, focus(state.current.view, boundsOf(boxes), sizeOf(page.drawing)));
};
