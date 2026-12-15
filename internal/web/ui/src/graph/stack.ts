// Pure: where boxes stacked in a column go, in a given order and at least a
// pitch apart, each as near the place it wants as the others let it be:
// boxes that crowd each other move apart around the middle of their wishes,
// rather than each pushing the next one down.

// Boxes that move together, by how far each wants to be from the first.
type Crowd = { readonly total: number; readonly count: number };

const meanOf = (crowd: Crowd): number => crowd.total / crowd.count;

/** The tops of the boxes, in order, for the tops they want. */
export const stacked = (wishes: readonly number[], pitch: number): readonly number[] => {
  // Taking each box's pitch off its wish leaves a sequence that must not fall:
  // the closest such sequence averages each run that would.
  const crowds = wishes.map((wish, i) => wish - i * pitch).reduce<readonly Crowd[]>((soFar, wish) => joined(soFar, { total: wish, count: 1 }), []);
  return crowds.flatMap((crowd) => Array.from({ length: crowd.count }, () => meanOf(crowd))).map((y, i) => y + i * pitch);
};

// The next crowd joins those before it that want to be further down.
const joined = (crowds: readonly Crowd[], next: Crowd): readonly Crowd[] => {
  const last = crowds.at(-1);
  return last !== undefined && meanOf(last) > meanOf(next)
    ? joined(crowds.slice(0, -1), { total: last.total + next.total, count: last.count + next.count })
    : [...crowds, next];
};
