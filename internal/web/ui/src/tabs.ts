// Pure: which tab a key moves to in a tab list (the ARIA tabs pattern).

/** The index of the tab `key` moves to from tab `from` of `count`, or undefined for other keys. */
export const tabAfter = (count: number, from: number, key: string): number | undefined => {
  switch (key) {
    case "ArrowRight":
      return (from + 1) % count;
    case "ArrowLeft":
      return (from - 1 + count) % count;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return undefined;
  }
};
