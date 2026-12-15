// Pure: what makes a layout hard to follow: links that cross, and links
// that run far up or down.
import type { GraphJSON } from "../model/graph.ts";
import type { Columns } from "./columns.ts";
import { centreY } from "./viewport.ts";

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
// of order; counted half by half, as thousands of links are common: each
// half's own, then for each value of the second half the first half's
// greater ones, found by binary search in the sorted first half.
const crossingsWithin = (layer: readonly Link[]): number =>
  outOfOrder(layer.toSorted((a, b) => a.from - b.from || a.to - b.to).map((link) => link.to)).count;

type Sorted = { readonly values: readonly number[]; readonly count: number };

const outOfOrder = (values: readonly number[]): Sorted => {
  if (values.length < 2) return { values, count: 0 };
  const half = Math.floor(values.length / 2);
  const [first, second] = [outOfOrder(values.slice(0, half)), outOfOrder(values.slice(half))];
  const across = sum(second.values.map((value) => countAbove(first.values, value)));
  return { values: [...first.values, ...second.values].toSorted((a, b) => a - b), count: first.count + second.count + across };
};

/** How many links of a box above cross those of a box below it: pairs that leave in the other order. */
export const crossingsBetween = (upper: readonly number[], lower: readonly number[]): number => {
  const ascending = upper.toSorted((a, b) => a - b);
  return sum(lower.map((value) => countAbove(ascending, value)));
};

const countAbove = (ascending: readonly number[], value: number): number => ascending.length - countAtMost(ascending, value, { low: 0, high: ascending.length });

type Range = { readonly low: number; readonly high: number };

// How many of the ascending values are at most the given one, by halving the range.
const countAtMost = (ascending: readonly number[], value: number, { low, high }: Range): number => {
  if (low >= high) return low;
  const middle = Math.floor((low + high) / 2);
  return (ascending[middle] ?? value) <= value ? countAtMost(ascending, value, { low: middle + 1, high }) : countAtMost(ascending, value, { low, high: middle });
};

// The links the graph draws as curves: entrypoint to root row, row to service.
export const layoutCost = (graph: GraphJSON, placed: Columns): Cost => costOf([entryPointLinks(placed), serviceLinks(graph, placed)]);

const entryPointLinks = (placed: Columns): readonly Link[] => {
  const entryPoints = new Map(placed.entryPoints.map((item) => [item.id, centreY(item.box)]));
  return placed.rows.flatMap(({ row, box }) => {
    const from = row.depth === 0 ? entryPoints.get(row.entryPoint ?? "") : undefined;
    return from === undefined ? [] : [{ from, to: centreY(box) }];
  });
};

const serviceLinks = (graph: GraphJSON, placed: Columns): readonly Link[] => {
  const services = new Map(placed.services.map((item) => [item.id, centreY(item.box)]));
  const servicesOf = Map.groupBy(
    graph.edges.filter((edge) => services.has(edge.to)),
    (edge) => edge.from,
  );
  return placed.rows.flatMap(({ row, box }) =>
    (servicesOf.get(row.router) ?? []).flatMap((edge) => {
      const to = services.get(edge.to);
      return to === undefined ? [] : [{ from: centreY(box), to }];
    }),
  );
};
