export type FileCounts = ReadonlyMap<string, ReadonlyMap<number, number>>;

type Lines = { readonly covered: number; readonly total: number };

const mostOf = (counts: readonly (ReadonlyMap<number, number> | undefined)[]): ReadonlyMap<number, number> =>
  new Map(
    [...Map.groupBy(counts.flatMap((perLine) => [...(perLine ?? [])]), ([line]) => line)].map(([line, entries]): [number, number] => [
      line,
      Math.max(...entries.map(([, count]) => count)),
    ]),
  );

// A line ran if any run executed it; every run lists every file, loaded or not.
export const mergeRuns = (runs: readonly FileCounts[]): FileCounts =>
  new Map([...new Set(runs.flatMap((run) => [...run.keys()]))].map((file): [string, ReadonlyMap<number, number>] => [file, mostOf(runs.map((run) => run.get(file)))]));

// The lines the browser tests ran or, for those they did not, the unit tests.
export const countLines = (browser: FileCounts, unit: ReadonlyMap<string, ReadonlySet<number>>): Lines => {
  const lines = [...browser].flatMap(([file, perLine]) => [...perLine].map(([line, count]) => count > 0 || (unit.get(file)?.has(line) ?? false)));
  return { covered: lines.filter(Boolean).length, total: lines.length };
};
