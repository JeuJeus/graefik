// Pure: a column's boxes in an order that crosses fewer links. Sorting by
// the average of their rows is close; neighbours then swap wherever that
// crosses fewer of their links. A swap changes no other pair's crossings,
// so each one lowers the total, and the swapping ends.
import { crossingsBetween } from "./cost.ts";

/** A box and where its links leave the column to its left, ascending. */
export type Linked = { readonly links: readonly number[] };

export const untangled = <T extends Linked>(boxes: readonly T[]): readonly T[] => swapped(boxes, 0, boxes.length);

// Alternately the pairs starting at even and at odd positions, each pair on
// its own; until a round of both swaps nothing (or, for safety against
// untrusted data, after as many rounds as there are boxes).
const swapped = <T extends Linked>(boxes: readonly T[], start: number, roundsLeft: number): readonly T[] => {
  const next = swappedPairs(swappedPairs(boxes, start), 1 - start);
  return next.every((box, i) => box === boxes[i]) || roundsLeft <= 1 ? next : swapped(next, start, roundsLeft - 1);
};

const swappedPairs = <T extends Linked>(boxes: readonly T[], start: number): readonly T[] => {
  const swaps = boxes.map((box, i) => (i - start) % 2 === 0 && isBetterSwapped(box, boxes[i + 1]));
  return boxes.map((box, i) => (swaps[i] === true ? (boxes[i + 1] ?? box) : swaps[i - 1] === true ? (boxes[i - 1] ?? box) : box));
};

const isBetterSwapped = (upper: Linked, lower: Linked | undefined): boolean =>
  lower !== undefined && crossingsBetween(lower.links, upper.links) < crossingsBetween(upper.links, lower.links);
