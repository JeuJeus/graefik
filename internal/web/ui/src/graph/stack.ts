// Pure: where boxes stacked in a column go, in a given order and kept apart,
// with their links as short as can be in sum: a box wants a top for each of
// its links, and anywhere between the middle two of those is as good. Boxes
// that crowd each other move together, to the middle of all their wishes,
// rather than each pushing the next one down.

/** A box: a top it wants for each of its links, and how far below its top the next box's may start. */
export type Wanted = { readonly tops: readonly number[]; readonly space: number };

// Boxes that move together: how many, and all their wishes, ascending, as
// if each box were where the first one is.
type Crowd = { readonly count: number; readonly wishes: readonly number[] };

/** The tops of the boxes, in order. */
export const stacked = (boxes: readonly Wanted[]): readonly number[] => {
  const offsets = offsetsOf(boxes);
  // Taking each box's offset off its wishes leaves boxes whose places must
  // not fall from one to the next: runs that would, move as one.
  const crowds = boxes
    .map((box, i) => box.tops.map((top) => top - (offsets[i] ?? 0)).toSorted((a, b) => a - b))
    .reduce<readonly Crowd[]>((soFar, wishes) => joined(soFar, { count: 1, wishes }), []);
  return crowds.flatMap((crowd) => Array.from({ length: crowd.count }, () => placeOf(crowd))).map((y, i) => y + (offsets[i] ?? 0));
};

// How far each box's top is below the first's when all are packed tight.
const offsetsOf = (boxes: readonly Wanted[]): readonly number[] =>
  boxes.slice(0, -1).reduce<readonly number[]>((offsets, box) => [...offsets, (offsets.at(-1) ?? 0) + box.space], [0]);

// Midway between the middle two wishes: the sum of the distances to all of
// them is least anywhere between those two.
const placeOf = ({ wishes }: Crowd): number => ((wishes[Math.floor((wishes.length - 1) / 2)] ?? 0) + (wishes[Math.floor(wishes.length / 2)] ?? 0)) / 2;

// The next crowd joins those before it that want to be further down.
const joined = (crowds: readonly Crowd[], next: Crowd): readonly Crowd[] => {
  const last = crowds.at(-1);
  return last !== undefined && placeOf(last) > placeOf(next)
    ? joined(crowds.slice(0, -1), { count: last.count + next.count, wishes: [...last.wishes, ...next.wishes].toSorted((a, b) => a - b) })
    : [...crowds, next];
};
