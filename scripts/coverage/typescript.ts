// Computes the TypeScript coverage badge: every script of the UI build
// (loaded by a browser test or not, counted by the V8 coverage the Playwright
// fixture saved) joined with the unit tests' lcov report. The only module
// here that reads or writes files.
//   node scripts/coverage/typescript.ts <build with source maps> <V8 coverage dir> <unit lcov> <badge JSON>
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { SourceMap, type SourceMapPayload } from "node:module";
import { dirname, join, relative, resolve } from "node:path";

import { badgeOf } from "./badge.ts";
import { countLines, type FileCounts, mergeRuns } from "./figure.ts";
import { coveredLines } from "./lcov.ts";
import { lineCounts, type Range } from "./lines.ts";

type V8Script = { readonly url: string; readonly source?: string; readonly functions: readonly { readonly ranges: readonly Range[] }[] };
type Run = ReadonlyMap<string, V8Script>;

const servedPrefix = "/ui/dist/";

const filesWith = (dir: string, extension: string): readonly string[] => readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(extension));

const runOf = (scripts: readonly V8Script[]): Run => new Map(scripts.map((script) => [new URL(script.url).pathname.slice(servedPrefix.length), script]));

const readRun = (file: string): Run => runOf((JSON.parse(readFileSync(file, "utf8")) as readonly V8Script[]).filter((script) => script.url.includes(servedPrefix)));

// The generated line is the original's only if the map has an entry on it:
// a comment line has none, and findEntry would answer with an earlier line's.
const originalLineOf = (sourceMap: SourceMap) => (line: number, column: number): number | undefined => {
  const entry = sourceMap.findEntry(line - 1, column) as { readonly generatedLine?: number; readonly originalLine?: number };
  return entry.generatedLine === line - 1 && entry.originalLine !== undefined ? entry.originalLine + 1 : undefined;
};

const countsOf = (buildDir: string, builtScript: string, run: Run): FileCounts => {
  const mapFile = join(buildDir, `${builtScript}.map`);
  const payload = JSON.parse(readFileSync(mapFile, "utf8")) as SourceMapPayload & { readonly sources: readonly string[] };
  const served = run.get(builtScript);
  const source = served?.source ?? readFileSync(join(buildDir, builtScript), "utf8");
  const ranges = served?.functions.flatMap((fn) => fn.ranges) ?? [{ startOffset: 0, endOffset: source.length, count: 0 }];
  const original = relative(process.cwd(), resolve(dirname(mapFile), payload.sources[0] ?? ""));
  return new Map([[original, lineCounts({ source, ranges }, originalLineOf(new SourceMap(payload)))]]);
};

const runCounts = (buildDir: string, run: Run): FileCounts =>
  mergeRuns(filesWith(buildDir, ".js").map((builtScript) => countsOf(buildDir, builtScript, run)));

const unitLines = (lcovFile: string): ReadonlyMap<string, ReadonlySet<number>> =>
  new Map([...coveredLines(readFileSync(lcovFile, "utf8"))].map(([file, lines]) => [relative(process.cwd(), file), lines]));

const [buildDir = "", v8Dir = "", lcovFile = "", badgeFile = ""] = process.argv.slice(2);
// The empty run keeps every file in the figure even when no test ran it.
const runs = [new Map(), ...filesWith(v8Dir, ".json").map((file) => readRun(join(v8Dir, file)))];
const browser = mergeRuns(runs.map((run) => runCounts(buildDir, run)));
writeFileSync(badgeFile, `${JSON.stringify(badgeOf(countLines(browser, unitLines(lcovFile))))}\n`);
