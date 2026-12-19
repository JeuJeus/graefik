import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const pageText = readFile(new URL("../../index.html", import.meta.url), "utf8");
const stylesheetText = readFile(new URL("../../style.css", import.meta.url), "utf8");

const buttonIds = ["snapshot-open", "refresh", "theme", "help"] as const;

const buttonMarkup = async (id: string): Promise<string> => {
  const match = new RegExp(`<button id="${id}"[^>]*>.*?</button>`, "s").exec(await pageText);
  return match?.[0] ?? "";
};

test("every header button has an icon of its own that assistive technology skips", async () => {
  await Promise.all(buttonIds.map(async (id) => {
    assert.match(await buttonMarkup(id), /<svg [^>]*aria-hidden="true"/, id);
  }));
  assert.match(await pageText, /<button class="legend-open touch-only"[^>]*>\s*<svg [^>]*aria-hidden="true"/);
});

test("every header button keeps its accessible name when its label is hidden", async () => {
  await Promise.all(buttonIds.map(async (id) => {
    assert.match(await buttonMarkup(id), /<button [^>]*aria-label="[^"]+"/, id);
  }));
  assert.match(await pageText, /<button class="legend-open touch-only"[^>]*aria-label="Legend"/);
});

test("the icons are inline: nothing is loaded for them", async () => {
  const svgs = (await pageText).match(/<svg .*?<\/svg>/gs) ?? [];

  assert.ok(svgs.length >= 5);
  svgs.forEach((svg) => {
    assert.doesNotMatch(svg, /href=|<image|<use|url\(/);
  });
});

test("the theme button shows the icon of the current theme only", async () => {
  const stylesheet = await stylesheetText;

  const theme = await buttonMarkup("theme");

  ["system", "light", "dark"].forEach((name) => {
    assert.match(theme, new RegExp(`<svg [^>]*class="[^"]*theme-${name}`), name);
    assert.match(stylesheet, new RegExp(`\\[data-theme="${name}"\\] #theme \\.theme-${name}`), name);
  });
});

test("icons take the ink of their button, so they follow both themes", async () => {
  assert.match(await stylesheetText, /header svg\s*\{[^}]*stroke:\s*currentColor/);
});
