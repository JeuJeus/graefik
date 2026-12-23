// Pure: a router's row: the host and path its rule matches, and its gates as pills.
import { gates, riskOf } from "../model/gates.ts";
import type { NodeJSON } from "../model/graph.ts";
import type { Lookups } from "../model/lookups.ts";
import { hostChoices, pathChoices } from "../model/matches.ts";
import { rowHeight } from "./columns.ts";
import { pillsOf } from "./pills.ts";
import type { PlacedRow } from "./placed.ts";
import type { Looks } from "./scene-types.ts";
import { boxCornerRadius, frame, type Line, middleBaseline, text, textInset } from "./shapes.ts";
import type { Box } from "./viewport.ts";

const rowLine: Line = { x: textInset, baseline: middleBaseline(rowHeight), font: "name" };

export const rowLook =
  (lookups: Lookups, item: PlacedRow): Looks =>
  (node, box) => {
    const rowGates = gates(lookups, item.row);
    const pills = pillsOf(rowGates, box);
    const risk = riskOf(lookups, item.row);
    const labelRoom: Box = { ...box, width: box.width - pills.width };
    return {
      parts: [frame(box, boxCornerRadius), text(rowLine, rowLabel(node), labelRoom), ...pills.parts],
      classes: risk === undefined ? [] : [`risk-${risk}`],
      label: [rowLabel(node), ...rowGates.map((gate) => gate.label)].join(", "),
      description: node.name,
    };
  };

// The first host and path the rule matches, and how many more it does.
const rowLabel = (node: NodeJSON): string => {
  if (isRuleUnread(node)) return node.name;
  const [hosts, paths] = [hostChoices(node), pathChoices(node)];
  const more = hosts.length - 1 + paths.length - 1;
  return `${hosts[0] ?? ""}${paths[0] ?? ""}${more > 0 ? ` +${String(more)}` : ""}`;
};

const isRuleUnread = (node: NodeJSON): boolean => (node.ruleError ?? "") !== "";
