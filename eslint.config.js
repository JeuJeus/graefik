// Lints the TypeScript UI: typescript-eslint (strict, type-aware) plus
// eslint-plugin-functional to enforce the functional style (see CLAUDE.md).
import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import functional from "eslint-plugin-functional";
import tseslint from "typescript-eslint";

export default defineConfig(
  { ignores: ["internal/web/ui/dist/**", "internal/web/ui/vendor/**", "node_modules/**"] },
  {
    files: ["internal/web/ui/src/**/*.ts", "e2e/browser/**/*.ts", "playwright.config.ts"],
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
    // Imperative by nature: test registrations and the DOM/network shell.
    // Only the side-effect rules are relaxed; immutability rules stay on.
    files: ["internal/web/ui/src/**/*.test.ts", "internal/web/ui/src/app.ts", "e2e/browser/**/*.ts"],
    rules: {
      "functional/no-expression-statements": "off",
      "functional/no-return-void": "off",
      "@typescript-eslint/no-floating-promises": "off",
    },
  },
  {
    // Tests set up and assert step by step, so they may be a little longer.
    files: ["internal/web/ui/src/**/*.test.ts", "e2e/browser/**/*.ts"],
    rules: {
      "max-lines-per-function": ["error", { max: 30, skipBlankLines: true, skipComments: true }],
    },
  },
  {
    // Browser tests pass Playwright's Page and Node Buffers around - mutable
    // objects by nature, like the DOM in the shell.
    files: ["e2e/browser/**/*.ts"],
    rules: {
      "functional/prefer-immutable-types": "off",
    },
  },
  {
    // The shell writes status text and the button state to the DOM; every
    // other mutation stays forbidden.
    files: ["internal/web/ui/src/app.ts"],
    rules: {
      "functional/immutable-data": ["error", { ignoreAccessorPattern: ["**.textContent", "**.disabled"] }],
      // DOM elements are mutable by nature and the shell exists to write to
      // them; immutability of data is enforced in the functional core.
      "functional/prefer-immutable-types": "off",
    },
  },
  {
    // An entry point, not part of the functional core: failing fast with an
    // error is how a misconfigured test run reports itself.
    files: ["playwright.config.ts"],
    rules: {
      "functional/no-throw-statements": "off",
    },
  },
);
