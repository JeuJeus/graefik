// Pure: the Exposure tab's findings list, most serious first.
import type { FindingJSON, GraphJSON } from "../model/graph.ts";
import { riskOf } from "../model/gates.ts";
import type { Model } from "../model/model.ts";

export type Level = "error" | "warning" | "note";

/** A finding as the panel lists it; level is undefined for one the UI doesn't know. */
export type FindingItem = {
  readonly level: Level | undefined;
  readonly title: string;
  readonly node: string;
  readonly subject: string;
  readonly detail: string;
};

/** The colour a finding is shown in. */
export type Tone = "danger" | "warn" | "note";

/** Findings of one level and title, as the panel lists them together. */
export type FindingGroup = {
  readonly level: Level | undefined;
  readonly title: string;
  readonly tone: Tone | undefined;
  readonly items: readonly FindingItem[];
};

/** The items grouped by level and title, groups in the order of their first item. */
export const findingGroups = (model: Model, items: readonly FindingItem[]): readonly FindingGroup[] =>
  [...Map.groupBy(items, (item) => `${item.level ?? ""}:${item.title}`).values()].flatMap((members) => {
    const [first] = members;
    return first === undefined ? [] : [{ level: first.level, title: first.title, tone: mostSevere(members.map((item) => findingTone(model, item))), items: members }];
  });

const tones: readonly Tone[] = ["danger", "warn", "note"];

const levelTones: ReadonlyMap<Level, Tone> = new Map([
  ["error", "danger"],
  ["warning", "warn"],
  ["note", "note"],
]);

/** The more severe of the finding's level and the risk the graph shows on its node's rows, so the two agree. */
export const findingTone = ({ graph, rows }: Model, item: FindingItem): Tone | undefined => {
  const risks = rows.filter((row) => row.router === item.node).map((row) => riskOf(graph, row));
  return mostSevere([...(item.level === undefined ? [] : [levelTones.get(item.level)]), ...risks]);
};

const mostSevere = (candidates: readonly (Tone | undefined)[]): Tone | undefined => tones.find((tone) => candidates.includes(tone));

const levels: readonly Level[] = ["error", "warning", "note"];

export const findingItems = (graph: GraphJSON): readonly FindingItem[] => {
  const names = new Map(graph.nodes.map((node) => [node.id, node.name]));
  return (graph.findings ?? [])
    .map((finding) => toItem(finding, names.get(finding.node) ?? nameOf(finding.node)))
    .toSorted((a, b) => rankOf(a.level) - rankOf(b.level));
};

const toItem = (finding: FindingJSON, subject: string): FindingItem => ({
  level: levels.find((level) => level === finding.level),
  title: finding.title,
  node: finding.node,
  subject,
  detail: finding.detail ?? "",
});

// A node id is "kind:name"; a finding may name a node the graph doesn't list.
const nameOf = (nodeId: string): string => nodeId.slice(nodeId.indexOf(":") + 1);

const rankOf = (level: Level | undefined): number => (level === undefined ? levels.length : levels.indexOf(level));
