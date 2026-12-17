export type Range = { readonly startOffset: number; readonly endOffset: number; readonly count: number };

type Script = { readonly source: string; readonly ranges: readonly Range[] };

// The original line (1-based) a generated position stands for, if any: types
// and comments leave nothing behind, and those lines are not code.
export type OriginalLineOf = (line: number, column: number) => number | undefined;

type CodeLine = { readonly line: number; readonly column: number; readonly offset: number };

const length = (range: Range): number => range.endOffset - range.startOffset;

const covers = (offset: number) => (range: Range): boolean => range.startOffset <= offset && offset < range.endOffset;

// V8 nests its ranges; the innermost one around a position is the one that
// says how often that position ran.
const countAt = (ranges: readonly Range[], offset: number): number =>
  ranges.filter(covers(offset)).reduce<Range | undefined>((innermost, range) => (innermost !== undefined && length(innermost) <= length(range) ? innermost : range), undefined)?.count ?? 0;

const toCodeLine = (match: RegExpExecArray, index: number): readonly CodeLine[] => {
  const indent = match[1] ?? "";
  return match[2] === "" ? [] : [{ line: index + 1, column: indent.length, offset: match.index + indent.length }];
};

const codeLinesOf = (source: string): readonly CodeLine[] => [...source.matchAll(/^([ \t]*)(\S?).*$/gm)].flatMap(toCodeLine);

const minimumPerLine = (hits: readonly { readonly line: number; readonly count: number }[]): ReadonlyMap<number, number> =>
  new Map([...Map.groupBy(hits, (hit) => hit.line)].map(([line, group]): [number, number] => [line, Math.min(...group.map((hit) => hit.count))]));

// How often each original line ran: the least of the generated lines it became.
export const lineCounts = ({ source, ranges }: Script, originalLineOf: OriginalLineOf): ReadonlyMap<number, number> =>
  minimumPerLine(
    codeLinesOf(source).flatMap(({ line, column, offset }) => {
      const original = originalLineOf(line, column);
      return original === undefined ? [] : [{ line: original, count: countAt(ranges, offset) }];
    }),
  );
