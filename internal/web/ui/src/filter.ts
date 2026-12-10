// Pure: what the header search and the findings-only toggle keep: the host
// cards shown and the graph rows not faded. Rows follow their cards, so the
// graph and the panel show the same hosts.
import type { HostCard, Way } from "./exposure.ts";
import { findingItems } from "./findings.ts";
import type { GraphJSON } from "./graph.ts";
import type { Model } from "./model.ts";
import { type Row, rowKey } from "./rows.ts";

export type Filter = { readonly term: string; readonly findingsOnly: boolean };

/** The hosts whose cards stay, and the keys of the rows that stay bright. */
export type Kept = { readonly hosts: ReadonlySet<string>; readonly rows: ReadonlySet<string> };

export const kept = (model: Model, filter: Filter): Kept => {
  const cards = model.cards.filter(cardFilter(model.graph, filter));
  return {
    hosts: new Set(cards.map((card) => card.host)),
    rows: new Set((isActive(filter) ? waysOf(cards) : model.rows).map(rowKey)),
  };
};

/** The keys of the drawn rows to fade: those the filter doesn't keep. */
export const fadedKeys = (model: Model, shown: Kept): ReadonlySet<string> =>
  new Set(model.rows.map(rowKey).filter((key) => !shown.rows.has(key)));

/** Says which selected hosts the filter hides, so a selection never shows nothing silently; "" when none. */
export const hiddenNote = (selected: readonly string[], shown: Kept): string => {
  const hidden = selected.filter((host) => !shown.hosts.has(host));
  return hidden.length === 0 ? "" : `Hidden by the search or Findings only: ${hidden.join(", ")}`;
};

const waysOf = (cards: readonly HostCard[]): readonly Row[] => cards.flatMap((card) => card.ways.map((way) => way.row));

// Unfiltered, rows that are a way into no host (a disabled router) stay too.
const isActive = (filter: Filter): boolean => filter.term.trim() !== "" || filter.findingsOnly;

const cardFilter = (graph: GraphJSON, filter: Filter): ((card: HostCard) => boolean) => {
  const names = new Map(graph.nodes.map((node) => [node.id, node.name]));
  const flagged = flaggedRouters(graph);
  return (card) => matches(searchedIn(names, card), filter.term.trim()) && (!filter.findingsOnly || isFlagged(flagged, card));
};

// Routers with an error or a warning; a note alone is nothing to filter for.
const flaggedRouters = (graph: GraphJSON): ReadonlySet<string> =>
  new Set(findingItems(graph).filter((item) => item.level === "error" || item.level === "warning").map((item) => item.node));

const isFlagged = (flagged: ReadonlySet<string>, card: HostCard): boolean => card.ways.some((way) => flagged.has(way.row.router));

// What a search looks in: the card's host, its ways' router names and paths.
const searchedIn = (names: ReadonlyMap<string, string>, card: HostCard): readonly string[] => [
  card.host,
  ...card.ways.flatMap((way) => wayTexts(names, way)),
];

const wayTexts = (names: ReadonlyMap<string, string>, way: Way): readonly string[] => [names.get(way.row.router) ?? "", ...way.paths];

// Host names are case-insensitive, so the search is too.
const matches = (texts: readonly string[], term: string): boolean =>
  texts.some((text) => text.toLowerCase().includes(term.toLowerCase()));
