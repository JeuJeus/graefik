import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

import { knownClasses } from "../model/graph.ts";

test("every class a node can get has a style", async () => {
  const stylesheet = await readFile(new URL("../../style.css", import.meta.url), "utf8");

  assert.deepEqual([...knownClasses].filter((c) => !stylesheet.includes(`.node.${c} `)), []);
});

const stylesheetUrl = new URL("../../style.css", import.meta.url);

test("a focused box stays fully visible when a selection or the filter fades it", async () => {
  assert.match(await readFile(stylesheetUrl, "utf8"), /#nodes \.node:focus-visible\s*\{[^}]*opacity:\s*1/);
});

test("placeholders use the muted ink, readable on both themes", async () => {
  assert.match(await readFile(stylesheetUrl, "utf8"), /::placeholder\s*\{[^}]*color:\s*var\(--muted\)/);
});

test("only what is absent, disabled or unused is dashed: a gate of another role is solid, an unknown reach dotted", async () => {
  const stylesheet = await readFile(stylesheetUrl, "utf8");

  const declarations = declarationsOf(stylesheet);
  const unknownReach = declarations.find((d) => d.selector === ".node.zone-unknown > rect:first-child" && d.property === "stroke-dasharray");

  assert.doesNotMatch(stylesheet, /role-other[^{]*\{[^}]*dash/);
  assert.equal(resolved(declarations, unknownReach?.value ?? ""), "1 3");
});

test("a zone band lies behind the graph: it takes no clicks, and each zone has its own look", async () => {
  const stylesheet = await readFile(stylesheetUrl, "utf8");

  assert.match(stylesheet, /\.band\s*\{[^}]*pointer-events:\s*none/);
  assert.match(stylesheet, /\.band text\s*\{[^}]*fill:\s*var\(--muted\)/);
  ["public", "lan", "unknown"].forEach((zone) => {
    assert.match(stylesheet, new RegExp(`\\.band\\.zone-${zone} > rect`));
  });
});

type Declaration = { readonly selector: string; readonly property: string; readonly value: string };

const withoutComments = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, "");

const declarationOf = (selector: string, text: string): Declaration => {
  const [property = "", ...value] = text.split(":");
  return { selector: selector.trim().replace(/\s+/g, " "), property: property.trim(), value: value.join(":").trim() };
};

// Innermost blocks only: the rules inside @media and @container are read without their wrapper.
const declarationsOf = (css: string): readonly Declaration[] =>
  [...withoutComments(css).matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap(([, selector = "", body = ""]) =>
    body.split(";").filter((text) => text.includes(":")).map((text) => declarationOf(selector, text)),
  );

// A value as the browser uses it: a custom property of :root replaced by its value.
const resolved = (declarations: readonly Declaration[], value: string): string =>
  value.replace(
    /^var\((--[\w-]+)\)$/,
    (written, name: string) => declarations.find((d) => d.selector === ":root" && d.property === name)?.value ?? written,
  );

// Which steps a property's lengths are compared with.
const families = [
  { properties: /^(padding|margin|gap|top|left)(-|$)/, steps: /^--space-/ },
  { properties: /^font(-size)?$/, steps: /^--text-/ },
  { properties: /^border-radius$/, steps: /^--radius/ },
  { properties: /^border(-(top|right|bottom|left))?(-width)?$/, steps: /^--(border|bar|stroke)-width$/ },
  { properties: /^outline$/, steps: /^--focus-width$/ },
  { properties: /^stroke-width$/, steps: /^--stroke-width$/ },
] as const;

// Equal to a step by chance, so written as numbers.
const equalByChance = new Set([
  ".node text { font: 12px var(--mono) }", // scene.ts fits the graph's text by its size
  ".node.entrypoint text { font: 650 12.5px system-ui, sans-serif }", // as .node text
  ".sheet-handle::before { border-radius: 2px }", // half its height
  ".swatch.service { border-radius: 6px }", // a service box's rounder corners, at a swatch's size
]);

// SVG writes a stroke width without its unit.
const lengthsIn = (value: string): readonly string[] =>
  /^\d*\.?\d+$/.test(value) ? [`${value}px`] : [...value.matchAll(/(?<![\w.-])\d*\.?\d+px\b/g)].map(([length]) => length);

const stepLengths = (declarations: readonly Declaration[], steps: RegExp): ReadonlySet<string> =>
  new Set(declarations.filter((d) => d.selector === ":root" && steps.test(d.property)).map((d) => d.value));

const writtenAsNumber = (declarations: readonly Declaration[]) => (family: (typeof families)[number]): readonly string[] => {
  const steps = stepLengths(declarations, family.steps);
  return declarations
    .filter((d) => family.properties.test(d.property) && lengthsIn(d.value).some((length) => steps.has(length)))
    .map((d) => `${d.selector} { ${d.property}: ${d.value} }`)
    .filter((written) => !equalByChance.has(written));
};

test("a spacing, font size, radius or border width equal to one of the page's steps is written as that step", async () => {
  const declarations = declarationsOf(await readFile(stylesheetUrl, "utf8"));

  assert.deepEqual(families.flatMap(writtenAsNumber(declarations)), []);
});

test("each length written as a number because it only equals a step by chance is still in the stylesheet", async () => {
  const declarations = declarationsOf(await readFile(stylesheetUrl, "utf8"));
  const written = new Set(declarations.map((d) => `${d.selector} { ${d.property}: ${d.value} }`));

  assert.deepEqual([...equalByChance].filter((exception) => !written.has(exception)), []);
});

// A phone's address bar makes 100vh taller than what is visible, so the page
// would scroll; no desktop browser can show it, hence a test on the style.
test("the app is as tall as the visible window, a phone's address bar included", async () => {
  assert.match(await readFile(stylesheetUrl, "utf8"), /\nbody \{[^}]*\bheight: 100dvh;/);
});
