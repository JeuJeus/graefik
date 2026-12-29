// Pure: the trace URL field's list of suggestions, as typing and the keys change it.

/** The suggestions containing what was typed, case ignored. */
export const narrowed = (urls: readonly string[], typed: string): readonly string[] =>
  urls.filter((url) => url.toLowerCase().includes(typed.toLowerCase()));

/** A suggestion around the first part matching what was typed, which the list shows in bold. */
export type MarkedParts = { readonly before: string; readonly match: string; readonly after: string };

export const markedParts = (url: string, typed: string): MarkedParts => {
  const at = typed === "" ? -1 : url.toLowerCase().indexOf(typed.toLowerCase());
  if (at < 0) return { before: url, match: "", after: "" };
  return { before: url.slice(0, at), match: url.slice(at, at + typed.length), after: url.slice(at + typed.length) };
};

type Move = (active: number | undefined, count: number) => number;

// Down and Up wrap around, as the list is short.
const moves: ReadonlyMap<string, Move> = new Map<string, Move>([
  ["ArrowDown", (active, count) => (active === undefined ? 0 : (active + 1) % count)],
  ["ArrowUp", (active, count) => (active === undefined || active === 0 ? count - 1 : active - 1)],
  ["Home", (_active, _count) => 0],
  ["End", (_, count) => count - 1],
]);

/** The suggestion active after the key, by index among count; none for any other key or no suggestions. */
export const movedActive = (active: number | undefined, count: number, key: string): number | undefined => {
  const move = moves.get(key);
  return move === undefined || count === 0 ? undefined : move(active, count);
};
