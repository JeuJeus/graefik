// Lints the TypeScript UI: typescript-eslint (strict, type-aware) plus
// eslint-plugin-functional to enforce the functional style (see
// docs/architecture.md, decisions 7 and 8).
import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import functional from "eslint-plugin-functional";
import tseslint from "typescript-eslint";

const uiSources = "internal/web/ui/src/**/*.ts";
const unitTests = ["internal/web/ui/src/**/*.test.ts", "internal/web/ui/src/**/*.test-helper.ts", "scripts/coverage/**/*.test.ts", "scripts/screenshots/**/*.test.ts"];
const coverageTools = "scripts/coverage/**/*.ts"; // the coverage figure; its pure modules keep every rule
const screenshotTools = "scripts/screenshots/**/*.ts"; // the shot list; pure, keeps every rule
const coverageShell = "scripts/coverage/typescript.ts"; // the one that reads and writes files
// DOM and network access live only in these shell modules; keys, tabs and
// theme next to them are pure and keep every rule.
const shell = [
  ...["about", "app", "dom", "drawing", "exposure-pane", "footer", "help-tooltip", "header", "lanes-pane", "legend", "snapshot-pane", "source"],
  ...["page", "panes", "shortcuts", "state", "trace-pane", "trace-suggestions", "view"],
].map((module) => `internal/web/ui/src/shell/${module}.ts`);
const themeScript = "internal/web/ui/src/shell/stored-theme.ts"; // and in this head script, for the theme
const paneFolders = ["graph", "exposure", "lanes", "trace"];
const browserTests = ["e2e/browser/**/*.ts", "e2e/visual/**/*.ts", "e2e/wasm/**/*.ts", "website/browser/**/*.ts", "scripts/screenshots/*.spec.ts"];
const playwrightConfig = "playwright.config.ts";
const playwrightConfigs = [playwrightConfig, "playwright.website.config.ts", "playwright.wasm.config.ts", "playwright.visual.config.ts", "playwright.screenshots.config.ts", "playwright.browsers.ts"];

export default defineConfig(
  { ignores: ["internal/web/ui/dist/**", "node_modules/**"] },
  {
    files: [uiSources, coverageTools, screenshotTools, ...browserTests, ...playwrightConfigs],
    extends: [
      js.configs.recommended,
      tseslint.configs.strictTypeChecked,
      tseslint.configs.stylisticTypeChecked,
      functional.configs.externalTypeScriptRecommended,
      functional.configs.recommended,
      functional.configs.stylistic,
    ],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      // Immutable data is modelled with `type`, the functional convention.
      "@typescript-eslint/consistent-type-definitions": ["error", "type"],
      // Per-field `readonly` is as strict as Readonly<T> and idiomatic TS.
      "functional/readonly-type": ["error", "keyword"],
      // Clean code: small, simple functions (limits just above today's maxima).
      complexity: ["error", 6],
      "max-lines-per-function": ["error", { max: 20, skipBlankLines: true, skipComments: true }],
      "max-depth": ["error", 2],
      "max-params": ["error", 3],
      "max-nested-callbacks": ["error", 3],
    },
  },
  {
    // A number says what it means: named, unless it is -1, 0, 1 or 2 (halving), or 0n or 1n.
    // Named means a const or an object's key, so detectObjects stays off.
    files: [uiSources],
    ignores: unitTests,
    rules: {
      "@typescript-eslint/no-magic-numbers": ["error", { ignore: [-1, 0, 1, 2, "0n", "1n"] }],
    },
  },
  {
    // Imperative by nature: test registrations and the DOM/network shell.
    // Only the side-effect rules are relaxed; immutability rules stay on.
    files: [...unitTests, ...shell, coverageShell, themeScript, ...browserTests],
    rules: {
      // A shell function may take no input: it reads the page or the network.
      "functional/functional-parameters": ["error", { enforceParameterCount: false }],
      // The Go runtime of wasm_exec.js is data and behaviour in one.
      "functional/no-mixed-types": "off",
      "functional/no-expression-statements": "off",
      "functional/no-return-void": "off",
      "@typescript-eslint/no-floating-promises": "off",
    },
  },
  {
    // DOM elements, Playwright's Page and Node Buffers are mutable by nature;
    // immutability of data is enforced in the functional core.
    files: [...shell, coverageShell, ...browserTests],
    rules: {
      "functional/prefer-immutable-types": "off",
    },
  },
  {
    // The shell writes text, the button state and the trace form's fields to
    // the DOM, and keeps its state between events in one ref box (`.current`),
    // which only ever gets new immutable values; every other mutation stays
    // forbidden.
    files: shell,
    rules: {
      "functional/immutable-data": [
        "error",
        { ignoreAccessorPattern: ["**.textContent", "**.disabled", "**.value", "**.selectedIndex", "**.current", "**.hidden"] },
      ],
    },
  },
  {
    // is-immutable-type 5.0.4 (the latest) caches immutability by a type's
    // recursion identity, which generic instances share (every `readonly X[]`
    // is ReadonlyArray), across files: lint results depended on file order,
    // first for tests, then for production code (rows.ts after viewport.ts).
    // Off everywhere until it is fixed; readonly-type,
    // type-declaration-immutability, immutable-data and no-let still enforce
    // immutability.
    files: [uiSources, coverageTools],
    rules: { "functional/prefer-immutable-types": "off" },
  },
  {
    // Tests set up and assert step by step, so they may be a little longer.
    files: [...unitTests, ...browserTests],
    rules: {
      "max-lines-per-function": ["error", { max: 30, skipBlankLines: true, skipComments: true }],
    },
  },
  ...paneFolders.map((pane) => ({
    // A pane imports only the shared model, never another pane; shell/ wires
    // the panes together. The model in turn knows no pane.
    files: [`internal/web/ui/src/${pane}/**/*.ts`],
    rules: {
      "no-restricted-imports": ["error", { patterns: paneFolders.filter((other) => other !== pane).map((other) => `../${other}/*`).concat("../shell/*") }],
    },
  })),
  {
    files: ["internal/web/ui/src/model/**/*.ts"],
    rules: { "no-restricted-imports": ["error", { patterns: [...paneFolders, "shell"].map((folder) => `../${folder}/*`) }] },
  },
  {
    // An entry point, not part of the functional core: failing fast with an
    // error is how a misconfigured test run reports itself.
    files: [playwrightConfig, "playwright.screenshots.config.ts"],
    rules: {
      "functional/no-throw-statements": "off",
    },
  },
);
