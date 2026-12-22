// Pure: a row's gates as pills at its right end, as many as leave its label room.
import type { Gate } from "../model/gates.ts";
import type { Part } from "./scene-types.ts";
import { fitted } from "./shapes.ts";
import type { Box } from "./viewport.ts";

type Pills = { readonly parts: readonly Part[]; readonly width: number };

/** The pills a row has room for and the width they take from its right end. */
export const pillsOf = (rowGates: readonly Gate[], box: Box): Pills => pillParts(withinRoom(rowGates, box), box);

// Pills line up right to left from the row's right end.
const pill = { height: 14, gap: 4, margin: 4, padding: 5, characterWidth: 5.9, baseline: 10.5, maxCharacters: 18, cornerRadius: 2 } as const;

// The label keeps this much of the row; gates that would take it are counted in a "+N" pill.
const labelMinimum = 150;

// The last gates that fit, behind a pill counting the earlier ones: a row's own gates, its login or the lack of one, come last.
const withinRoom = (rowGates: readonly Gate[], box: Box): readonly Gate[] => {
  const room = box.width - pill.margin - labelMinimum;
  const widthOf = (some: readonly Gate[]): number => some.reduce((sum, gate) => sum + sizedPill(gate).width + pill.gap, 0);
  if (widthOf(rowGates) <= room) return rowGates;
  const kept = rowGates.map((_, dropped) => rowGates.slice(dropped + 1)).find((tail) => widthOf([moreGate(rowGates.length - tail.length), ...tail]) <= room) ?? [];
  return [moreGate(rowGates.length - kept.length), ...kept];
};

const moreGate = (count: number): Gate => ({ label: `+${String(count)}`, classes: ["more"] });

type SizedPill = { readonly gate: Gate; readonly label: string; readonly width: number };

const pillParts = (rowGates: readonly Gate[], box: Box): Pills => {
  const sized = rowGates.map(sizedPill);
  const total = sized.reduce((sum, sizedOne) => sum + sizedOne.width + pill.gap, 0);
  const y = (box.height - pill.height) / 2;
  const laidOut = sized.reduce<{ readonly left: number; readonly parts: readonly Part[] }>(
    (soFar, { gate, label, width }) => ({
      left: soFar.left + width + pill.gap,
      parts: [...soFar.parts, ...pillOf(gate, label, { x: soFar.left, y, width, height: pill.height })],
    }),
    { left: box.width - pill.margin - total + pill.gap, parts: [] },
  );
  return { parts: laidOut.parts, width: total + pill.margin };
};

const sizedPill = (gate: Gate): SizedPill => {
  const label = fitted(gate.label, pill.maxCharacters * pill.characterWidth, pill.characterWidth);
  return { gate, label, width: label.length * pill.characterWidth + 2 * pill.padding };
};

const pillOf = (gate: Gate, label: string, at: Box): readonly Part[] => [
  {
    tag: "rect",
    attributes: { ...boxAttributes(at), rx: String(pill.cornerRadius), class: ["pill", ...gate.classes].join(" ") },
  },
  {
    tag: "text",
    attributes: { x: String(at.x + pill.padding), y: String(at.y + pill.baseline), class: "pill-text" },
    text: label,
  },
];

const boxAttributes = (box: Box): Readonly<Record<string, string>> => ({
  x: String(box.x),
  y: String(box.y),
  width: String(box.width),
  height: String(box.height),
});
