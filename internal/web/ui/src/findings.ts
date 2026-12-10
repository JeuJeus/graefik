// Pure: the Exposure tab's findings list, most serious first.
import type { FindingJSON, GraphJSON } from "./graph.ts";
import type { Model } from "./model.ts";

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

export const findingTone = (_model: Model, _item: FindingItem): Tone | undefined => undefined;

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
