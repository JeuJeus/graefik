// Pure: the trace URL field's list of suggestions, as typing and the keys change it.

/** The suggestions containing what was typed, case ignored. */
export const narrowed = (urls: readonly string[], typed: string): readonly string[] =>
  urls.filter((url) => url.toLowerCase().includes(typed.toLowerCase()));

/** A suggestion around the first part matching what was typed, which the list shows in bold. */
export type MarkedParts = { readonly before: string; readonly match: string; readonly after: string };

// Lowercasing İ, for one, adds a character: positions in the lowercased URL
// would then miss the original's.
const keepsLengthLowercased = (url: string): boolean => url.toLowerCase().length === url.length;

export const markedParts = (url: string, typed: string): MarkedParts => {
  const at = typed === "" || !keepsLengthLowercased(url) ? -1 : url.toLowerCase().indexOf(typed.toLowerCase());
  if (at < 0) return { before: url, match: "", after: "" };
  return { before: url.slice(0, at), match: url.slice(at, at + typed.length), after: url.slice(at + typed.length) };
};

// Where each key moves to; Down and Up wrap around, as the list is short.
// Home and End stay the field's, to move its cursor. A map, so a key like
// "constructor" never reaches a built-in property.
const targets = (active: number | undefined, count: number): ReadonlyMap<string, number> =>
  new Map([
    ["ArrowDown", active === undefined ? 0 : (active + 1) % count],
    ["ArrowUp", active === undefined || active === 0 ? count - 1 : active - 1],
  ]);

/** The suggestion active after the key, by index among count; none for any other key or no suggestions. */
export const movedActive = (active: number | undefined, count: number, key: string): number | undefined =>
  count === 0 ? undefined : targets(active, count).get(key);
