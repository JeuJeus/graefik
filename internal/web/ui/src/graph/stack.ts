// Pure: where boxes stacked in a column go, in a given order and at least a
// pitch apart, each as near the place it wants as the others let it be:
// boxes that crowd each other move apart around the middle of their wishes,
// rather than each pushing the next one down.

// Boxes that move together, by how far each wants to be from the first.
type Crowd = { readonly total: number; readonly count: number };

const meanOf = (crowd: Crowd): number => crowd.total / crowd.count;

/** A box: the top it wants, and how far below its top the next box's may start. */
export type Wanted = { readonly top: number; readonly space: number };

/** The tops of the boxes, in order. */
export const stacked = (boxes: readonly Wanted[]): readonly number[] => {
  const offsets = offsetsOf(boxes);
  // Taking each box's offset off its wish leaves a sequence that must not
  // fall: the closest such sequence averages each run that would.
  const crowds = boxes.map((box, i) => box.top - (offsets[i] ?? 0)).reduce<readonly Crowd[]>((soFar, wish) => joined(soFar, { total: wish, count: 1 }), []);
  return crowds.flatMap((crowd) => Array.from({ length: crowd.count }, () => meanOf(crowd))).map((y, i) => y + (offsets[i] ?? 0));
};

// How far each box's top is below the first's when all are packed tight.
const offsetsOf = (boxes: readonly Wanted[]): readonly number[] =>
  boxes.slice(0, -1).reduce<readonly number[]>((offsets, box) => [...offsets, (offsets.at(-1) ?? 0) + box.space], [0]);

// The next crowd joins those before it that want to be further down.
const joined = (crowds: readonly Crowd[], next: Crowd): readonly Crowd[] => {
  const last = crowds.at(-1);
  return last !== undefined && meanOf(last) > meanOf(next)
    ? joined(crowds.slice(0, -1), { total: last.total + next.total, count: last.count + next.count })
    : [...crowds, next];
};
