import type { GraphJSON, NodeJSON } from "../../internal/web/ui/src/model/graph.ts";
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./coverage.ts";
import { chooseTheme, dangerOf, openLoaded, openWith, themeButton } from "./app.ts";
import { publicWithoutLogin } from "./graphs.ts";
import { type Box, boxOf, linesOf } from "./measure.ts";

// The header says what matters first: how many hosts the Internet reaches, the ones without a login in red.
test("the status sums up the exposure, the hosts without a login in red", async ({ page }) => {
  await openWith(page, publicWithoutLogin);

  await expect(page.locator("#status")).toHaveText("1 host reachable from the internet, 1 without a login. 0 findings.");
  await expect(page.locator("#status strong")).toHaveText("1 without a login");
  expect(await page.locator("#status strong").evaluate((node) => getComputedStyle(node).color)).toBe(await dangerOf(page));
});

// The header bar: the title, what was loaded, then the controls.
test("the header reads title, status, search with its key, At-risk hosts only, Reload, theme, help", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 700 });
  await openLoaded(page);

  const lines = (await page.locator("header").innerText()).split("\n").map((line) => line.trim()).filter(Boolean);

  expect(lines).toEqual(["Graefik", await page.locator("#status").innerText(), "/", "At-risk hosts only", "Reload", "Theme: system", "Keys"]);
  await expect(page.getByRole("button", { name: "Reload" })).toHaveAttribute("aria-keyshortcuts", "r");
});

const setStatus = (page: Page, text: string): Promise<void> =>
  page.locator("#status").evaluate((status, content) => {
    status.replaceChildren(content);
  }, text);

// The three zones: identity (logo, title, status), search with the filter, actions.
const zonesOf = async (page: Page): Promise<{ identity: Box; search: Box; actions: Box }> => ({
  identity: await boxOf(page.locator("header > .identity")),
  search: await boxOf(page.locator("header > .filters")),
  actions: await boxOf(page.locator("header > .actions")),
});

test("on a desktop the search stays centred in the header whatever the status says", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 700 });
  await openLoaded(page);
  const header = await boxOf(page.locator("header"));
  const centreOf = (box: Box): number => box.x + box.width / 2;
  const searchCentres = await Promise.all(
    ["Short", "A much longer status that tells how many hosts the Internet reaches, and how many of them have no login at all."].map(async (text) => {
      await setStatus(page, text);
      return centreOf((await zonesOf(page)).search);
    }),
  );

  searchCentres.forEach((searchCentre) => {
    expect(Math.abs(searchCentre - centreOf(header))).toBeLessThanOrEqual(2);
  });
});

[390, 700, 1400].forEach((width) => {
  test(`at ${String(width)}px the zones follow identity, search, actions without overlapping`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    await openLoaded(page);
    await setStatus(page, "12 hosts reachable from the internet, 3 without a login; 4 of unknown reach. 20 findings.");

    const { identity, search, actions } = await zonesOf(page);
    const header = await boxOf(page.locator("header"));

    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "no overflow").toBe(true);
    [identity, search, actions].forEach((zone) => {
      expect(zone.x).toBeGreaterThanOrEqual(header.x);
      expect(zone.x + zone.width).toBeLessThanOrEqual(header.x + header.width + 1);
    });
    const isBefore = (first: Box, second: Box): boolean =>
      first.y + first.height <= second.y ? true : first.x + first.width <= second.x;
    expect(isBefore(identity, search), "identity before search").toBe(true);
    expect(isBefore(search, actions), "search before actions").toBe(true);
    await expect(page.locator("header > :visible")).toHaveCount(3);
  });
});

// The Snapshot button shows only on the browser demo, as a fifth action.
[744, 1001, 1301, 1421].forEach((width) => {
  test(`at ${String(width)}px the header stays one row with the Snapshot button shown`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    await openLoaded(page);
    await page.locator("#snapshot-open").evaluate((button) => {
      button.removeAttribute("hidden");
    });

    expect(await rowsOf(page.locator("header > :visible")), "header rows").toBe(1);
    expect(await rowsOf(page.locator(".actions > button:visible")), "button rows").toBe(1);
    expect(await linesOf(page.locator("#status")), "status lines").toBeLessThanOrEqual(4);
    expect(await hasNothingRunningOff(page.locator("header .identity")), "the status stays in its zone").toBe(true);
  });
});

const buttonTexts = async (page: Page): Promise<readonly string[]> =>
  (await page.locator("header button:visible").allInnerTexts()).map((text) => text.trim());

// The window alone does not tell the room: the header may have less of it.
test("the header shortens its labels when it is narrow itself, in a wide window too", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 700 });
  await openLoaded(page);
  expect(await buttonTexts(page)).toEqual(["At-risk hosts only", "Reload", "Theme: system", "Keys"]);

  await page.locator("body").evaluate((body) => {
    body.style.setProperty("width", "1200px");
  });

  expect(await buttonTexts(page)).toEqual(["At-risk", "Reload", "System", "Keys"]);
});

test("a header too narrow for the short labels shows its actions as icons alone, still named", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 700 });
  await openLoaded(page);

  expect(await buttonTexts(page)).toEqual(["At-risk", "", "", ""]);
  await expect(page.getByRole("button", { name: "Reload" })).toBeVisible();
  await expect(themeButton(page)).toHaveAttribute("title", "Theme: system");
});

test("on a phone the Snapshot button has its label, as the others", async ({ page }) => {
  await page.setViewportSize({ width: 430, height: 800 });
  await openLoaded(page);
  await page.locator("#snapshot-open").evaluate((button) => {
    button.removeAttribute("hidden");
  });

  expect(await buttonTexts(page)).toContain("Snapshot");
});

test("the keyboard reaches the header in its visual order", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 700 });
  await openLoaded(page);

  await page.locator("header .search input").focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "At-risk hosts only" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Reload" })).toBeFocused();
});

const boxesOf = (elements: Locator): Promise<readonly string[]> =>
  elements.evaluateAll((all) =>
    all.map((element) => {
      const box = element.getBoundingClientRect();
      return [box.left, box.top, box.width].map(Math.round).join(" ");
    }),
  );

// "system", "light" and "dark" differ in length; the button is as wide as the
// longest, so the items beside it do not jump when the theme changes.
[700, 1400].forEach((width) => {
  test(`at ${String(width)}px the header items keep their places as the theme changes`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    await openLoaded(page);

    const system = await boxesOf(page.locator("header > :visible"));
    await chooseTheme(page, "Theme: light");
    const light = await boxesOf(page.locator("header > :visible"));
    await chooseTheme(page, "Theme: dark");
    const dark = await boxesOf(page.locator("header > :visible"));

    expect([light, dark]).toEqual([system, system]);
  });
});

// Which half of its track the switch's knob is in: the state by shape, not colour.
const knobSideOf = (toggle: Locator): Promise<string> =>
  toggle.evaluate((button) => {
    const centreOf = (selector: string): number => {
      const box = button.querySelector(selector)?.getBoundingClientRect();
      return box === undefined ? Number.NaN : box.left + box.width / 2;
    };
    return centreOf(".knob") < centreOf(".switch") ? "left" : "right";
  });

[390, 700, 1400].forEach((width) => {
  test(`at ${String(width)}px the at-risk switch moves its knob, and no header item`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    await openLoaded(page);
    const toggle = page.getByRole("button", { name: "At-risk hosts only" });
    const off = [await knobSideOf(toggle), await boxesOf(page.locator("header > :visible"))];

    await toggle.click();

    expect([await knobSideOf(toggle), await boxesOf(page.locator("header > :visible"))]).toEqual(["right", off[1]]);
    expect(off[0]).toBe("left");
  });
});

const heightsOf = (elements: Locator): Promise<readonly number[]> =>
  elements.evaluateAll((all) => all.map((element) => element.getBoundingClientRect().height));

const topsOf = (elements: Locator): Promise<readonly number[]> =>
  elements.evaluateAll((all) => all.map((element) => Math.round(element.getBoundingClientRect().top)));

// The logo is drawn by the stylesheet, not an <img>: the page has no images,
// so any image would be injected markup (see the test on Traefik names in loading.spec.ts).
test("the header shows the logo before the title", async ({ page }) => {
  await openLoaded(page);

  const logo = await page.locator("h1").evaluate((title) => getComputedStyle(title, "::before").backgroundImage);
  expect(logo).toContain("/ui/favicon.svg");
});

// On a phone the theme button names only the theme, so the buttons fit one line.
test("on a phone the header's buttons share one line, the theme button naming only the theme", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openLoaded(page);

  await expect(themeButton(page)).toHaveAccessibleName("Theme: system");
  expect(await themeButton(page).innerText()).toBe("System");
  expect(new Set(await topsOf(page.locator(".actions > button:visible"))).size, "button lines").toBe(1);
});

// The rows the elements are laid out in: boxes that overlap vertically share one
// (items of different heights in a row have different tops, so tops alone don't tell).
const rowsOf = (elements: Locator): Promise<number> =>
  elements.evaluateAll((all) => {
    // A display: contents wrapper has no box of its own: its children are the items.
    const boxes = all.map((element) => element.getBoundingClientRect()).filter((box) => box.width > 0).sort((a, b) => a.top - b.top);
    return boxes.reduce(
      (state, box) => (box.top < state.bottom ? { rows: state.rows, bottom: Math.max(state.bottom, box.bottom) } : { rows: state.rows + 1, bottom: box.bottom }),
      { rows: 0, bottom: -Infinity },
    ).rows;
  });

const hasNothingRunningOff = (element: Locator): Promise<boolean> =>
  element.evaluate((node) => node.scrollWidth <= node.clientWidth);

// From a tablet up the header is one bar: title, status, search and buttons
// side by side, no label broken, the status within three lines.
[744, 768, 1001, 1024, 1301, 1400].forEach((width) => {
  test(`at ${String(width)}px the header is one row without breaking a label`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    await openLoaded(page);

    expect(await rowsOf(page.locator("header > :visible")), "header rows").toBe(1);
    expect(new Set(await heightsOf(page.locator("header button:visible"))).size, "buttons of one height").toBe(1);
    expect(await linesOf(page.locator("#status")), "status lines").toBeLessThanOrEqual(3);
    expect(await hasNothingRunningOff(page.locator("header")), "nothing runs off").toBe(true);
  });
});

// The status is dynamic: with hundreds of hosts and findings it is longer. It
// may take more lines, but never pushes the controls onto more rows.
const manyPublicHosts = {
  nodes: [
    { id: "entrypoint:web", kind: "entrypoint", name: "web", zone: "public" },
    ...Array.from({ length: 480 }, (_, i): NodeJSON => ({
      id: `router:p${String(i)}`,
      kind: "router",
      name: `p${String(i)}`,
      status: "enabled",
      hosts: [`p${String(i)}.example`],
      ways: [{ entryPoint: "entrypoint:web", guard: "none" }],
    })),
  ],
  edges: Array.from({ length: 480 }, (_, i) => ({ from: "entrypoint:web", to: `router:p${String(i)}` })),
} satisfies GraphJSON;

const expectHeaderRows = async (page: Page, rows: number): Promise<void> => {
  await openWith(page, manyPublicHosts);
  await expect(page.locator("#status")).toContainText("480 hosts");
  expect(await rowsOf(page.locator("header > :visible")), "header rows").toBe(rows);
  expect(await hasNothingRunningOff(page.locator("header")), "nothing runs off").toBe(true);
};

test("with a long status the header is still one row on a tablet, its search readable and the red part whole", async ({ page }) => {
  await page.setViewportSize({ width: 744, height: 800 });

  await expectHeaderRows(page, 1);
  expect((await page.locator(".search").boundingBox())?.width ?? 0, "search width").toBeGreaterThanOrEqual(110);
  expect(await linesOf(page.locator("#status strong")), "lines of the red part").toBe(1);
});

test("a larger font size in the browser leaves the status its room beside the search", async ({ page }) => {
  await page.setViewportSize({ width: 744, height: 800 });
  await openLoaded(page);
  const { width } = await boxOf(page.locator("#status"));

  await page.locator("html").evaluate((root) => {
    root.style.setProperty("font-size", "24px");
  });

  expect((await boxOf(page.locator("#status"))).width).toBeCloseTo(width, 0);
});

test("with a long status the header is still three rows (the zones) when narrower than a tablet", async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 800 });

  await expectHeaderRows(page, 3);
});

// Narrower than a tablet the header is three rows, with a mouse too: the
// identity, the search with its switch, then all buttons on one line.
[500, 641, 700, 740].forEach((width) => {
  test(`at ${String(width)}px the header is three rows with the buttons on one line`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    await openLoaded(page);

    expect(await rowsOf(page.locator("header > :visible")), "header rows").toBe(3);
    expect(new Set(await topsOf(page.locator(".actions > button:visible"))).size, "button lines").toBe(1);
  });
});

// A tablet with touch gets one row too, not the phone's three.
test.describe("on a touch tablet", () => {
  test.use({ hasTouch: true, isMobile: true });

  [744, 1024, 1101, 1280].forEach((width) => {
    test(`at ${String(width)}px the header is one row`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await openLoaded(page);

      expect(await rowsOf(page.locator("header > :visible")), "header rows").toBe(1);
      expect(await hasNothingRunningOff(page.locator("header")), "nothing runs off").toBe(true);
    });
  });

  test("with room for them the labels are full, as with a mouse", async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 1024 });
    await openLoaded(page);

    expect(await buttonTexts(page)).toEqual(["At-risk hosts only", "Reload", "Theme: system", "Legend"]);
  });
});

// On a phone (touch, so there is no Keys button) the header is three rows:
// the identity, the search with the switch, then the buttons.
test.describe("on a phone", () => {
  test.use({ hasTouch: true, isMobile: true });

  [320, 375, 390, 430].forEach((width) => {
    test(`at ${String(width)}px the header is three rows, the search with its switch on their own`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await openLoaded(page);

      expect(await rowsOf(page.locator("header > :visible")), "header rows").toBe(3);
      expect(await rowsOf(page.locator("header .filters, .actions > button:visible")), "the filters' and the buttons' rows").toBe(2);
      expect(await rowsOf(page.locator(".actions > button:visible")), "button rows").toBe(1);
      expect(await hasNothingRunningOff(page.locator("header")), "nothing runs off").toBe(true);
    });

    test(`at ${String(width)}px the red part of the status stays on one line`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await openLoaded(page);

      expect(await linesOf(page.locator("#status strong")), "lines of the red part").toBe(1);
    });
  });
});
