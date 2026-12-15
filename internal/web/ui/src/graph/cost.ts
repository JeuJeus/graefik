// Pure: what makes a layout hard to follow: links that cross, and links
// that run far up or down.

/** A line between two neighbouring columns: the y where it leaves and where it arrives. */
export type Link = { readonly from: number; readonly to: number };

export type Cost = { readonly crossings: number; readonly travel: number };

export const costOf = (layers: readonly (readonly Link[])[]): Cost => ({
  crossings: sum(layers.map(crossingsWithin)),
  travel: sum(layers.flat().map((link) => Math.abs(link.to - link.from))),
});

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

// Two links cross when one leaves above the other and arrives below it. In
// leaving order (ties by arrival), that is every pair whose arrivals are out
// of order; counted by merge sort, as thousands of links are common.
const crossingsWithin = (layer: readonly Link[]): number =>
  outOfOrder(layer.toSorted((a, b) => a.from - b.from || a.to - b.to).map((link) => link.to)).count;

type Sorted = { readonly values: readonly number[]; readonly count: number };

const outOfOrder = (values: readonly number[]): Sorted => {
  if (values.length < 2) return { values, count: 0 };
  const half = Math.floor(values.length / 2);
  const [first, second] = [outOfOrder(values.slice(0, half)), outOfOrder(values.slice(half))];
  const across = sum(second.values.map((value) => first.values.length - countAtMost(first.values, value, { low: 0, high: first.values.length })));
  return { values: [...first.values, ...second.values].toSorted((a, b) => a - b), count: first.count + second.count + across };
};

type Range = { readonly low: number; readonly high: number };

// How many of the ascending values are at most the given one, by halving the range.
const countAtMost = (ascending: readonly number[], value: number, { low, high }: Range): number => {
  if (low >= high) return low;
  const middle = Math.floor((low + high) / 2);
  return (ascending[middle] ?? value) <= value ? countAtMost(ascending, value, { low: middle + 1, high }) : countAtMost(ascending, value, { low, high: middle });
};
