// Pure: the header's one-line summary of what is exposed.
import type { HostCard, Way } from "../model/exposure.ts";
import { openZoneOf, reachesOn } from "../model/gates.ts";
import type { Model } from "../model/model.ts";

/** The summary in three parts; the alarm is what the header shows in red, empty when there is none. */
export type Summary = { readonly lead: string; readonly alarm: string; readonly tail: string };

export const summary = (model: Model): Summary => {
  const { graph, cards } = model;
  const reached = cards.map((card) => ({ ...card, ways: card.ways.filter((way) => reachesOn(model, way.row)) }));
  const internet = reached.filter((card) => card.ways.some(isFromInternet));
  const withoutLogin = internet.filter((card) => isOpenFromInternet(model, card));
  const unknownReach = reached.filter((card) => !internet.includes(card) && card.ways.some(isOfUnknownReach));
  const reach = `${counted(internet.length, "host")} reachable from the internet, `;
  const unguarded = `${String(withoutLogin.length)} without a login`;
  return {
    ...(withoutLogin.length === 0 ? { lead: reach + unguarded, alarm: "" } : { lead: reach, alarm: unguarded }),
    tail: `${unknownReachText(unknownReach.length)}. ${counted((graph.findings ?? []).length, "finding")}.`,
  };
};

const counted = (count: number, noun: string): string => `${String(count)} ${noun}${count === 1 ? "" : "s"}`;

const unknownReachText = (count: number): string => (count === 0 ? "" : `; ${String(count)} of unknown reach`);

const isOfUnknownReach = (way: Way): boolean => (way.entryPoint?.zone ?? "unknown") === "unknown";

const isFromInternet = (way: Way): boolean => way.entryPoint?.zone === "public";

const isOpenFromInternet = (model: Model, card: HostCard): boolean =>
  card.ways.some((way) => openZoneOf(model, way.row) === "public");
