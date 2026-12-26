import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

import { markingShots } from "./markings.ts";

const markingsPage = new URL("../../docs/markings.md", import.meta.url);

const imagesOf = (page: string): readonly string[] => [...page.matchAll(/\.\.\/res\/img\/screenshots\/markings\/([\w-]+\.png)/gu)].map((match) => match[1] ?? "");

test("the markings page shows every marking shot, and only those", async () => {
  const page = await readFile(markingsPage, "utf8");

  assert.deepEqual(imagesOf(page).toSorted(), markingShots.map((shot) => shot.fileName).toSorted());
});

test("every marking shot has its own file", () => {
  const fileNames = markingShots.map((shot) => shot.fileName);

  assert.equal(new Set(fileNames).size, fileNames.length);
});
