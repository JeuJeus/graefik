import type { Locator, Page } from "@playwright/test";
import type { GraphJSON } from "../../internal/web/ui/src/model/graph.ts";
import { expect, test } from "./coverage.ts";
import { chipMeanings, drawing, hostName, isDark, nodesOf, openWith, row, search, themeButton, traceOn } from "./app.ts";
import { chain, publicWithoutLogin, traced, withWarning } from "./graphs.ts";
import { opacityOf } from "./measure.ts";

const routeTrace = async (page: Page): Promise<void> => {
  await page.route("**/api/trace?**", (route) => route.fulfill({ json: traced }));
};

const chipLocators = (page: Page): readonly Locator[] => chipMeanings.map(([chip]) => page.locator("#legend-dialog .chip", { hasText: chip }).first());

// WCAG 2.1 contrast of an element's text against the first background
// behind it; the browser's white when nothing paints one.
const contrastOf = (element: Locator): Promise<number> =>
  element.evaluate((node) => {
    const channels = (css: string): number[] => (css.match(/[\d.]+/g) ?? []).map(Number);
    const isOpaque = (css: string): boolean => (channels(css)[3] ?? 1) > 0;
    const backgroundOf = (at: Element | null): number[] =>
      at === null
        ? [255, 255, 255]
        : isOpaque(getComputedStyle(at).backgroundColor)
          ? channels(getComputedStyle(at).backgroundColor)
          : backgroundOf(at.parentElement);
    const linear = (value: number): number => {
      const share = value / 255;
      return share <= 0.03928 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
    };
    const luminance = ([red = 0, green = 0, blue = 0]: number[]): number =>
      0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
    const [lighter = 0, darker = 0] = [luminance(channels(getComputedStyle(node).color)), luminance(backgroundOf(node))].sort((a, b) => b - a);
    return (lighter + 0.05) / (darker + 0.05);
  });

const illegible = async (texts: readonly Locator[]): Promise<readonly string[]> => {
  const ratios = await Promise.all(texts.map(contrastOf));
  const names = await Promise.all(texts.map((text) => text.evaluate((node) => node.outerHTML.slice(0, 60))));
  return names.filter((_, index) => (ratios[index] ?? 0) < 4.5);
};

// Every theme on either system: a chosen theme must hold up against the
// system's opposite, the native controls included.
const legibilityCases = (["light", "dark"] as const).flatMap((colorScheme) =>
  (["system", "light", "dark"] as const).map((theme) => ({ colorScheme, theme })),
);

// The theme a visit starts with, as if chosen on an earlier one.
const storeTheme = async (page: Page, theme: string): Promise<void> => {
  await page.addInitScript((stored) => {
    localStorage.setItem("graefik-theme", stored);
  }, theme);
};

const headerAndPanelText = (page: Page): readonly Locator[] => [
  page.locator("h1"),
  page.locator("#status"),
  page.locator("#refresh"),
  themeButton(page),
  search(page),
  page.getByRole("tab", { name: "Lanes" }),
  page.locator("#findings li").first(),
  ...[0, 1, 2].map((index) => page.locator("#findings .level").nth(index)),
  hostName(page, "app.example"),
  page.getByRole("contentinfo").locator(".identity"),
  page.getByRole("contentinfo").getByRole("link").first(),
];

// A finding in each tone: app's red row, a warning on a service, a note on other's plain row.
const inEveryTone = {
  ...withWarning,
  findings: [
    ...withWarning.findings,
    { level: "warning", node: "service:other", title: "A warning" },
    { level: "note", node: "router:other", title: "A note" },
  ],
} satisfies GraphJSON;

const pressedButtonAndHelpText = (page: Page): readonly Locator[] => [
  page.getByRole("button", { name: "At-risk hosts only" }),
  page.locator("#help-title"),
  page.locator("#help-dialog dd").first(),
  page.locator("#help-dialog kbd").first(),
  page.locator("#help-close"),
];

// A line's or shape's colour against the background it is drawn on (WCAG 1.4.11 asks 3:1).
const graphicContrastOf = (element: Locator, property: "stroke" | "fill"): Promise<number> =>
  element.evaluate((node, paint) => {
    const channels = (css: string): number[] => (css.match(/[\d.]+/g) ?? []).map(Number);
    const isOpaque = (css: string): boolean => (channels(css)[3] ?? 1) > 0;
    const backgroundOf = (at: Element | null): number[] =>
      at === null
        ? [255, 255, 255]
        : isOpaque(getComputedStyle(at).backgroundColor)
          ? channels(getComputedStyle(at).backgroundColor)
          : backgroundOf(at.parentElement);
    const linear = (value: number): number => {
      const share = value / 255;
      return share <= 0.03928 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
    };
    const luminance = ([red = 0, green = 0, blue = 0]: number[]): number =>
      0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
    const background = backgroundOf(document.querySelector("#graph"));
    const [lighter = 0, darker = 0] = [luminance(channels(getComputedStyle(node)[paint])), luminance(background)].sort((a, b) => b - a);
    return (lighter + 0.05) / (darker + 0.05);
  }, property);

const belowThreeToOne = (ratios: Readonly<Record<string, number>>): readonly (readonly [string, number])[] =>
  Object.entries(ratios).filter(([, ratio]) => ratio < 3);

(["light", "dark"] as const).forEach((colorScheme) => {
  test.describe(`on a ${colorScheme} system`, () => {
    test.use({ colorScheme });

    test("the graph's edges, arrowheads and plain box borders stand out from its background (WCAG 1.4.11)", async ({ page }) => {
      await openWith(page, chain);

      const ratios = {
        edge: await graphicContrastOf(page.locator("#edges .edge").first(), "stroke"),
        arrowhead: await graphicContrastOf(page.locator("#arrow path"), "fill"),
        router: await graphicContrastOf(nodesOf(page, "router").locator("rect").first(), "stroke"),
        service: await graphicContrastOf(nodesOf(page, "service").locator("rect").first(), "stroke"),
      };

      expect(belowThreeToOne(ratios)).toEqual([]);
    });
  });
});

legibilityCases.forEach(({ colorScheme, theme }) => {
  test.describe(`on a ${colorScheme} system with the ${theme} theme`, () => {
    test.use({ colorScheme });

    test("header and panel text is legible (WCAG AA)", async ({ page }) => {
      await storeTheme(page, theme);
      await openWith(page, inEveryTone);
      expect(await isDark(page), "the theme in effect").toBe(theme === "dark" || (theme === "system" && colorScheme === "dark"));

      expect(await illegible(headerAndPanelText(page))).toEqual([]);
    });

    test("the pressed At-risk hosts only button and the help are legible (WCAG AA)", async ({ page }) => {
      await storeTheme(page, theme);
      await openWith(page, withWarning);
      expect(await isDark(page), "the theme in effect").toBe(theme === "dark" || (theme === "system" && colorScheme === "dark"));
      await page.getByRole("button", { name: "At-risk hosts only" }).click();
      await page.locator("#help").click();

      expect(await illegible(pressedButtonAndHelpText(page))).toEqual([]);
    });
  });
});

// Secondary text: the notes and numbers the panel sets in the muted ink.
const withSecondaryText = {
  ...publicWithoutLogin,
  nodes: publicWithoutLogin.nodes.map((node) => (node.kind === "router" ? { ...node, rule: "Host(`app.example`)", priority: "1000", tls: true } : node)),
  findings: [{ level: "note", node: "router:app", title: "Public router without login", detail: "public entrypoints: web" }],
} satisfies GraphJSON;

const secondaryText = (page: Page): readonly Locator[] =>
  ["#findings .finding p", "#hosts .via span", ".lane h3 span", ".route .priority", ".route small", "#hidden-note"].map((selector) =>
    page.locator(selector).first(),
  );

legibilityCases.forEach(({ colorScheme, theme }) => {
  test.describe(`secondary text on a ${colorScheme} system with the ${theme} theme`, () => {
    test.use({ colorScheme });

    test("is legible (WCAG AA)", async ({ page }) => {
      await storeTheme(page, theme);
      await openWith(page, withSecondaryText);

      expect(await illegible(secondaryText(page))).toEqual([]);
    });
  });
});

legibilityCases.forEach(({ colorScheme, theme }) => {
  test.describe(`the legend on a ${colorScheme} system with the ${theme} theme`, () => {
    test.use({ colorScheme });

    test("is legible (WCAG AA)", async ({ page }) => {
      await storeTheme(page, theme);
      await openWith(page, chain);
      await page.keyboard.press("l");

      expect(await illegible([page.locator("#legend-dialog li").first(), page.locator("#legend-dialog h2"), page.locator("#legend-dialog h3").first(), ...chipLocators(page)])).toEqual([]);
    });
  });
});

// Its texts, a third-party name, its links, and the footer's button that opens it.
const aboutText = (page: Page): readonly Locator[] => [
  page.getByRole("contentinfo").getByRole("button", { name: "About" }),
  ...["#about-dialog h2", "#about-dialog h3", "#about-dialog p", "#about-dialog .notice-name", "#about-dialog a"].map((selector) => page.locator(selector).first()),
];

legibilityCases.forEach(({ colorScheme, theme }) => {
  test.describe(`the About dialog on a ${colorScheme} system with the ${theme} theme`, () => {
    test.use({ colorScheme });

    test("is legible (WCAG AA)", async ({ page }) => {
      await storeTheme(page, theme);
      await openWith(page, chain);
      await page.getByRole("contentinfo").getByRole("button", { name: "About" }).click();

      expect(await illegible(aboutText(page))).toEqual([]);
    });
  });
});

// The trace's verdict, steps and notes.
const traceText = (page: Page): readonly Locator[] =>
  ["#trace-result .hop .verdict", "#trace-result .step small", "#trace-result .hop > small"].map((selector) =>
    page.locator(selector).first(),
  );

legibilityCases.forEach(({ colorScheme, theme }) => {
  test.describe(`trace text on a ${colorScheme} system with the ${theme} theme`, () => {
    test.use({ colorScheme });

    test("is legible (WCAG AA)", async ({ page }) => {
      await storeTheme(page, theme);
      await openWith(page, chain);
      await routeTrace(page);
      await traceOn(page, "web · Unknown reach", "http://app.example/");
      await expect(page.locator("#trace-result .verdict")).toHaveText("Reaches app");

      expect(await illegible(traceText(page))).toEqual([]);
    });
  });
});

// Text drawn in the graph against the fill of the box it sits in (the first rect of its node).
const nodeTextContrasts = (page: Page): Promise<readonly number[]> =>
  page.locator("#nodes .node text").evaluateAll((texts) => {
    const channels = (css: string): number[] => (css.match(/[\d.]+/g) ?? []).map(Number);
    const linear = (value: number): number => {
      const share = value / 255;
      return share <= 0.03928 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
    };
    const luminance = ([red = 0, green = 0, blue = 0]: number[]): number => 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
    const fillOf = (element: Element | null): number => luminance(channels(element === null ? "0 0 0" : getComputedStyle(element).fill));
    return texts.map((text) => {
      const [lighter = 0, darker = 0] = [fillOf(text), fillOf(text.closest(".node")?.querySelector("rect") ?? null)].sort((x, y) => y - x);
      return (lighter + 0.05) / (darker + 0.05);
    });
  });

const belowAA = (ratios: readonly number[]): readonly number[] => ratios.filter((ratio) => ratio < 4.5);

legibilityCases.forEach(({ colorScheme, theme }) => {
  test.describe(`graph text on a ${colorScheme} system with the ${theme} theme`, () => {
    test.use({ colorScheme });

    test("is legible against its box (WCAG AA)", async ({ page }) => {
      await storeTheme(page, theme);
      await openWith(page, publicWithoutLogin);

      const ratios = await nodeTextContrasts(page);

      expect(ratios.length).toBeGreaterThan(3);
      expect(belowAA(ratios)).toEqual([]);
    });
  });
});

// Faded is still text: 0.45 keeps the ink of a box at about 3:1 on the paper.
test("what a selection or the filter fades stays at least 45% opaque", async ({ page }) => {
  await openWith(page, withWarning);
  await row(page, "app").click();

  expect(await opacityOf(row(page, "other"))).toBeGreaterThanOrEqual(0.45);

  await page.getByRole("button", { name: "At-risk hosts only" }).click();
  await drawing(page).click({ position: { x: 5, y: 5 } });

  expect(await opacityOf(row(page, "other"))).toBeGreaterThanOrEqual(0.45);
});
