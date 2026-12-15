// Pure: a column's boxes in an order that crosses fewer links. Sorting by
// the average of their rows is close; neighbours then swap wherever that
// crosses fewer of their links. A swap changes no other pair's crossings,
// so each one lowers the total, and the swapping ends.
import { crossingsBetween } from "./cost.ts";

/** A box and where its links leave the column to its left, ascending. */
export type Linked = { readonly links: readonly number[] };

// Sorting by average leaves boxes near their place: a few rounds of swaps
// refine it. Bounded, so untrusted data cannot make the rounds many.
const roundsAtMost = 32;

// Each round, the pairs starting at even, then at odd positions swap where
// that crosses fewer links; once a round swaps nothing, the rest do neither.
export const untangled = <T extends Linked>(boxes: readonly T[]): readonly T[] =>
  Array.from({ length: roundsAtMost }).reduce<Rounds<T>>((soFar) => (soFar.settled ? soFar : round(soFar.boxes)), { boxes, settled: false }).boxes;

type Rounds<T> = { readonly boxes: readonly T[]; readonly settled: boolean };

const round = <T extends Linked>(boxes: readonly T[]): Rounds<T> => {
  const next = swappedPairs(swappedPairs(boxes, 0), 1);
  return { boxes: next, settled: next.every((box, i) => box === boxes[i]) };
};

const swappedPairs = <T extends Linked>(boxes: readonly T[], start: number): readonly T[] => {
  const swaps = boxes.map((box, i) => (i - start) % 2 === 0 && isBetterSwapped(box, boxes[i + 1]));
  return boxes.map((box, i) => (swaps[i] === true ? (boxes[i + 1] ?? box) : swaps[i - 1] === true ? (boxes[i - 1] ?? box) : box));
};

const isBetterSwapped = (upper: Linked, lower: Linked | undefined): boolean =>
  lower !== undefined && crossingsBetween(lower.links, upper.links) < crossingsBetween(upper.links, lower.links);
