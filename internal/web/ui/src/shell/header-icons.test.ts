import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";

const pageText = readFile(new URL("../../index.html", import.meta.url), "utf8");
const stylesheetText = readFile(new URL("../../style.css", import.meta.url), "utf8");
const iconsDirectory = new URL("../../icons/", import.meta.url);

const iconNames = ["snapshot", "reload", "theme-system", "theme-light", "theme-dark", "keys", "legend"] as const;
const buttonIds = ["snapshot-open", "refresh", "theme", "help"] as const;

const buttonMarkup = async (id: string): Promise<string> => {
  const match = new RegExp(`<button id="${id}"[^>]*>.*?</button>`, "s").exec(await pageText);
  return match?.[0] ?? "";
};

test("every header button has an icon of its own that assistive technology skips", async () => {
  await Promise.all(buttonIds.map(async (id) => {
    assert.match(await buttonMarkup(id), /<span class="icon icon-[a-z-]+" aria-hidden="true"><\/span>/, id);
  }));
  assert.match(await pageText, /<button class="legend-open touch-only"[^>]*>\s*<span class="icon icon-legend" aria-hidden="true">/);
});

test("every header button keeps its accessible name", async () => {
  await Promise.all(buttonIds.map(async (id) => {
    assert.match(await buttonMarkup(id), /<button [^>]*aria-label="[^"]+"/, id);
  }));
  assert.match(await pageText, /<button class="legend-open touch-only"[^>]*aria-label="Legend"/);
});

test("the header has no inline SVG: the icons are files", async () => {
  assert.doesNotMatch(/<header>.*<\/header>/s.exec(await pageText)?.[0] ?? "", /<svg/);
  assert.deepEqual([...(await readdir(iconsDirectory))].toSorted(), iconNames.map((name) => `${name}.svg`).toSorted());
});

test("an icon file is a plain drawing: no script, no reference to another file", async () => {
  await Promise.all(iconNames.map(async (name) => {
    const drawing = await readFile(new URL(`${name}.svg`, iconsDirectory), "utf8");

    assert.match(drawing, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 24 24"/, name);
    assert.doesNotMatch(drawing, /href=|<image|<use|<script|url\(|on\w+=/, name);
  }));
});

test("an icon is drawn through a mask, so it takes the ink of its button in both themes", async () => {
  const stylesheet = await stylesheetText;

  iconNames.forEach((name) => {
    assert.match(stylesheet, new RegExp(`\\.icon-${name}\\s*\\{[^}]*mask-image:\\s*url\\(/ui/icons/${name}\\.svg\\)`), name);
  });
  assert.match(stylesheet, /\.icon\s*\{[^}]*background-color:\s*currentColor/);
});

test("the theme button shows the icon of the current theme only", async () => {
  const stylesheet = await stylesheetText;

  ["system", "light", "dark"].forEach((name) => {
    assert.match(stylesheet, new RegExp(`\\[data-theme="${name}"\\] #theme \\.icon-theme-${name}`), name);
  });
});

test("the labels stay on narrow screens, shortened: the theme button names only the theme", async () => {
  const stylesheet = await stylesheetText;

  assert.equal(stylesheet.match(/\.btn-label\s*\{[^}]*display:\s*none/g)?.length, 1, "only the narrowest tablets hide labels");
  assert.match(await buttonMarkup("theme"), /<span class="wide-only">Theme: <\/span>/);
});

test("the at-risk switch sits with the search in one filter group, which phones keep on one line", async () => {
  assert.match(await pageText, /<div class="filters">\s*<label class="search">.*?<button id="at-risk-only"/s);
  assert.match(await stylesheetText, /@media \(max-width: 767px\)\s*\{[^@]*\.filters\s*\{[^}]*display:\s*flex/);
});

test("on the narrowest tablets the icons stand alone, their labels staying the accessible names", async () => {
  assert.match(await stylesheetText, /@media \(min-width: 768px\) and \(max-width: 899px\)\s*\{[^}]*header \.btn-label\s*\{[^}]*display:\s*none/);
});

test("the Legend button over the graph has the icon too, and keeps its label", async () => {
  assert.match(await pageText, /<button class="legend-open" type="button" aria-keyshortcuts="l">\s*<span class="icon icon-legend" aria-hidden="true"><\/span>Legend<\/button>/);
  assert.match(await stylesheetText, /#graph-bar \.legend-open\s*\{[^}]*display:\s*inline-flex/);
});

test("an icon-only button says what it does on hover: its title is its accessible name", async () => {
  const markup = await pageText;

  await Promise.all(buttonIds.map(async (id) => {
    const button = await buttonMarkup(id);
    const name = /aria-label="([^"]+)"/.exec(button)?.[1];

    assert.ok(button.includes(`title="${name ?? "?"}"`), id);
  }));
  assert.match(markup, /<button class="legend-open touch-only"[^>]*title="Legend"/);
});

test("the Legend icon has filled swatches, so it differs from the outlined Keys icon", async () => {
  assert.match(await readFile(new URL("legend.svg", iconsDirectory), "utf8"), /<rect [^>]*fill="#000"/);
});
