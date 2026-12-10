// Pure: the header's one-line summary of what is exposed.
import type { HostCard, Way } from "./exposure.ts";
import { openZoneOf, reachesOn } from "./gates.ts";
import type { GraphJSON } from "./graph.ts";
import type { Model } from "./model.ts";

/** The summary in three parts; the alarm is what the header shows in red. */
export type Summary = { readonly lead: string; readonly alarm: string; readonly tail: string };

export const summary = ({ graph, cards }: Model): Summary => {
  const reached = cards.map((card) => ({ ...card, ways: card.ways.filter((way) => reachesOn(graph, way.row)) }));
  const internet = reached.filter((card) => card.ways.some(isFromInternet));
  const withoutLogin = internet.filter((card) => isOpenFromInternet(graph, card));
  const unknownReach = reached.filter((card) => !internet.includes(card) && card.ways.some(isOfUnknownReach));
  return {
    lead: `${counted(internet.length, "host")} reachable from the internet, `,
    alarm: `${String(withoutLogin.length)} without a login`,
    tail: `${unknownReachText(unknownReach.length)}. ${counted((graph.findings ?? []).length, "finding")}.`,
  };
};

const counted = (count: number, noun: string): string => `${String(count)} ${noun}${count === 1 ? "" : "s"}`;

const unknownReachText = (count: number): string => (count === 0 ? "" : `; ${String(count)} of unknown reach`);

const isOfUnknownReach = (way: Way): boolean => (way.entryPoint?.zone ?? "unknown") === "unknown";

const isFromInternet = (way: Way): boolean => way.entryPoint?.zone === "public";

const isOpenFromInternet = (graph: GraphJSON, card: HostCard): boolean =>
  card.ways.some((way) => openZoneOf(graph, way.row) === "public");
