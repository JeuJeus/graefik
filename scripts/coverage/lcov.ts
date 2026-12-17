type Hit = { readonly line: number; readonly count: number };

const hitOf = (text: string): readonly Hit[] => {
  const match = /^DA:(\d+),(\d+)/.exec(text);
  return match === null ? [] : [{ line: Number(match[1]), count: Number(match[2]) }];
};

const linesOfRecord = (record: string): readonly [string, ReadonlySet<number>] => {
  const texts = record.split("\n");
  const file = texts.find((text) => text.startsWith("SF:"))?.slice("SF:".length) ?? "";
  return [file, new Set(texts.flatMap(hitOf).filter((hit) => hit.count > 0).map((hit) => hit.line))];
};

// The lines that ran, per file, of an lcov report (the unit tests' coverage).
export const coveredLines = (report: string): ReadonlyMap<string, ReadonlySet<number>> =>
  new Map(report.split("end_of_record").filter((record) => record.includes("SF:")).map(linesOfRecord));
