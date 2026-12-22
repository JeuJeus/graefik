// For the tests only (tsconfig.build.json leaves it out of the UI): the
// stylesheets as index.html links them.
import { readFile } from "node:fs/promises";

const uiRoot = new URL("../../", import.meta.url);
const stylesheetLink = /<link rel="stylesheet" href="\/ui\/([^"]+)">/g;

export const readUiFile = async (path: string): Promise<string> => readFile(new URL(path, uiRoot), "utf8");

const linkedStylesheetPaths = (page: string): readonly string[] => [...page.matchAll(stylesheetLink)].map(([, path = ""]) => path);

// The page's styles as the browser applies them: every stylesheet index.html links, in that order.
export const readPageStyles = async (): Promise<string> =>
  (await Promise.all(linkedStylesheetPaths(await readUiFile("index.html")).map(readUiFile))).join("\n");
