import type { Locator, Page, Route } from "@playwright/test";
import { expect, test } from "./coverage.ts";

import type { GraphJSON } from "../../internal/web/ui/src/model/graph.ts";
import { openApp } from "./open.ts";

// A load has finished well: Reload is back and the status is neither empty,
// loading nor the failure, whatever summary it shows.
const expectLoaded = async (page: Page): Promise<void> => {
  await expect(page.locator("#refresh")).toBeEnabled();
  await expect(page.locator("#status")).not.toHaveText(/^(|Loading…|Routing data unavailable)$/);
};

const openLoaded = async (page: Page): Promise<void> => {
  await openApp(page, "/");
  await expectLoaded(page);
};

const refreshGraph = async (page: Page): Promise<void> => {
  await page.locator("#refresh").click();
  await expectLoaded(page);
};

test("loads and draws the routing graph", async ({ page }) => {
  await openApp(page, "/");

  await expect(page.locator("#status")).toHaveText(/^\d+ hosts? reachable from the internet, \d+ without a login(; \d+ of unknown reach)?\. \d+ findings?\.$/);
  await expect(nodesOf(page).first()).toBeVisible();
});

// The strict CSP (no inline scripts/styles, same origin only) must not break
// the page; a violation would mean something is blocked or injected.
test("runs without Content Security Policy violations", async ({ page }) => {
  await openLoaded(page);

  const violations = (await page.consoleMessages())
    .map((m) => m.text())
    .filter((text) => text.includes("Content Security Policy"));
  expect(violations).toEqual([]);
});

// e2e/dynamic.yaml has a router named "<img src=x onerror=alert(1)>" with a
// middleware "<b>bold</b>" (Traefik's error message repeats it). Such names
// may only ever be text: checked in the DOM, since the CSP alone would only
// block execution, not the injection itself.
test("renders HTML in Traefik names as text, never as markup", async ({ page }) => {
  await openLoaded(page);

  await expect(page.locator("img")).toHaveCount(0);
  await expect(page.locator("b")).toHaveCount(0);
});

test("refresh button loads the graph again", async ({ page }) => {
  await openLoaded(page);

  const reload = page.waitForRequest("**/api/graph", { timeout: 5000 });
  await refreshGraph(page);

  await reload;
});

// One load at a time, so a slower earlier response cannot overwrite a newer one:
// the button stays disabled until the running load has finished.
test("refresh is disabled while a load is running", async ({ page }) => {
  await openLoaded(page);
  const release = Promise.withResolvers<undefined>();
  await page.route("**/api/graph", async (route) => {
    await release.promise;
    await route.continue();
  });

  await page.locator("#refresh").click();
  await expect(page.locator("#refresh")).toBeDisabled();
  release.resolve(undefined);

  await expectLoaded(page);
});

// Feedback while fetching. The click sets it synchronously, so a refresh test
// waiting for the load waits for the new one, not the old text.
test("shows Loading… while the graph is fetched", async ({ page }) => {
  await page.route("**/api/graph", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await route.continue();
  });

  await openApp(page, "/");

  await expect(page.locator("#status")).toHaveText("Loading…");
  await expectLoaded(page);
});

// Same data, deterministic layout: a refresh must not move, grow or shrink anything.
test("refresh with unchanged data keeps the drawing identical", async ({ page }) => {
  await openLoaded(page);
  const before = await drawing(page).innerHTML();

  await refreshGraph(page);

  expect(await drawing(page).innerHTML(), "drawing changed after refresh").toBe(before);
});

const drawing = (page: Page): Locator => page.locator("#graph svg");

const nodesOf = (page: Page, kind = "node"): Locator => page.locator(`#graph g.${kind}`);

const chain = {
  nodes: [
    { id: "entrypoint:web", kind: "entrypoint", name: "web" },
    { id: "router:app", kind: "router", name: "app", status: "enabled" },
    { id: "service:app", kind: "service", name: "app" },
  ],
  edges: [
    { from: "entrypoint:web", to: "router:app" },
    { from: "router:app", to: "service:app" },
  ],
};

const openWith = async (page: Page, graph: GraphJSON): Promise<void> => {
  await page.route("**/api/graph", (route) => route.fulfill({ json: graph }));
  await openLoaded(page);
};

const centreXOf = async (node: Locator): Promise<number> => {
  const box = await node.boundingBox();
  expect(box, "node not drawn").not.toBeNull();
  return (box?.x ?? 0) + (box?.width ?? 0) / 2;
};

test("requests flow left to right: entrypoint, then router, then service", async ({ page }) => {
  await openWith(page, chain);

  const [entrypoint = 0, router = 0, service = 0] = await Promise.all(
    ["entrypoint", "router", "service"].map((kind) => centreXOf(nodesOf(page, kind))),
  );

  expect(router - entrypoint, "router right of the entrypoint").toBeGreaterThan(50);
  expect(service - router, "service right of the router").toBeGreaterThan(50);
});

// Two hosts on one public entrypoint: selecting one leaves the other dimmed.
const twoHosts = {
  nodes: [
    { id: "entrypoint:web", kind: "entrypoint", name: "web", zone: "public" },
    ...["app", "other"].flatMap((name) => [
      { id: `router:${name}`, kind: "router", name, status: "enabled", hosts: [`${name}.example`], ways: [{ entryPoint: "entrypoint:web", guard: "none" }] },
      { id: `service:${name}`, kind: "service", name },
    ]),
  ],
  edges: ["app", "other"].flatMap((name) => [
    { from: "entrypoint:web", to: `router:${name}` },
    { from: `router:${name}`, to: `service:${name}` },
  ]),
};

const row = (page: Page, name: string): Locator => nodesOf(page, "router").filter({ hasText: `${name}.example` });

const hostCard = (page: Page, host: string): Locator => page.locator("#hosts .host-card").filter({ hasText: host });

const expectSelected = async (page: Page, name: string, other: string): Promise<void> => {
  await expect(row(page, name)).toHaveClass(/\blit\b/);
  await expect(nodesOf(page, "entrypoint")).toHaveClass(/\blit\b/);
  await expect(row(page, other)).not.toHaveClass(/\blit\b/);
  expect(Number(await row(page, other).evaluate((node) => getComputedStyle(node).opacity)), "the rest dimmed").toBeLessThan(1);
};

// Selected for good, ready for a test of what clears it.
const openWithAppSelected = async (page: Page): Promise<void> => {
  await openWith(page, twoHosts);
  await row(page, "app").click();
  await expectSelected(page, "app", "other");
};

test("clicking a router lights the ways into its host and marks the host's card on Exposure", async ({ page }) => {
  await openWith(page, twoHosts);
  await page.getByRole("tab", { name: "Lanes" }).click();

  await row(page, "app").click();

  await expectSelected(page, "app", "other");
  await expect(page.getByRole("tab", { name: "Exposure" })).toHaveAttribute("aria-selected", "true");
  await expect(hostCard(page, "app.example")).toHaveAttribute("aria-current", "true");
  await expect(hostCard(page, "other.example")).not.toHaveAttribute("aria-current", "true");
});

// Nodes are buttons: reachable with Tab, and Enter selects them too.
test("a router is selected with the keyboard as well", async ({ page }) => {
  await openWith(page, twoHosts);

  await row(page, "app").focus();
  await page.keyboard.press("Enter");

  await expectSelected(page, "app", "other");
});

const lookOf = (node: Locator): Promise<string> =>
  node.locator(":first-child").evaluate((box) => {
    const style = getComputedStyle(box);
    return `${style.fill} ${style.stroke} ${style.strokeDasharray}`;
  });

// A router's border shows its state: selecting it must not repaint it.
test("a clicked router keeps its look", async ({ page }) => {
  await openWith(page, chain);
  const router = nodesOf(page, "router");
  const before = await lookOf(router);

  await router.click();

  expect(await lookOf(router), "router repainted").toBe(before);
});

// web redirects to websecure, and app is served on both: two ways, neither redirected.
const appOnBoth = {
  nodes: [
    { id: "entrypoint:web", kind: "entrypoint", name: "web", zone: "public", redirectTo: "entrypoint:websecure" },
    { id: "entrypoint:websecure", kind: "entrypoint", name: "websecure", zone: "public" },
    {
      id: "router:app",
      kind: "router",
      name: "app",
      status: "enabled",
      hosts: ["app.example"],
      ways: ["web", "websecure"].map((name) => ({ entryPoint: `entrypoint:${name}`, guard: "none" })),
    },
    { id: "service:app", kind: "service", name: "app" },
  ],
  edges: [
    { from: "entrypoint:web", to: "router:app" },
    { from: "entrypoint:websecure", to: "router:app" },
    { from: "router:app", to: "service:app" },
  ],
};

test("selecting a host lights only the edges its ways run along, not the redirect between its entrypoints", async ({ page }) => {
  await openWith(page, appOnBoth);

  await row(page, "app").first().click();

  await expect(page.locator("#edges .edge.lit")).toHaveCount(4);
  await expect(page.locator("#edges .edge.redirect")).not.toHaveClass(/\blit\b/);
});

test("a lit box says it is pressed, the others that they are not", async ({ page }) => {
  await openWith(page, twoHosts);

  await row(page, "app").first().click();

  await expect(page.locator("#nodes .node.lit")).not.toHaveCount(0);
  await expect(page.locator("#nodes .node:not(.lit)[aria-pressed=\"false\"]")).not.toHaveCount(0);
  await expect(page.locator("#nodes .node.lit:not([aria-pressed=\"true\"])")).toHaveCount(0);
});

const expectNothingSelected = async (page: Page): Promise<void> => {
  await expect(page.locator("#graph .lit")).toHaveCount(0);
  await expect(page.locator('#hosts [aria-current="true"]')).toHaveCount(0);
};

test("clicking the background clears the selection", async ({ page }) => {
  await openWithAppSelected(page);

  await drawing(page).click({ position: { x: 5, y: 5 } });

  await expectNothingSelected(page);
});

test("a host card's name selects its ways in the graph", async ({ page }) => {
  await openWith(page, twoHosts);

  await hostCard(page, "app.example").getByRole("button", { name: "app.example", exact: true }).click();

  await expectSelected(page, "app", "other");
  await expect(hostCard(page, "app.example")).toHaveAttribute("aria-current", "true");
});

const opacityOf = (element: Locator): Promise<number> => element.evaluate((node) => Number(getComputedStyle(node).opacity));

const search = (page: Page): Locator => page.getByRole("searchbox", { name: "Filter hosts" });

test("the search hides the cards of the hosts it doesn't match and fades their rows", async ({ page }) => {
  await openWith(page, twoHosts);

  await search(page).fill("APP");

  await expect(hostCard(page, "app.example")).toBeVisible();
  await expect(hostCard(page, "other.example")).toBeHidden();
  await expect.poll(() => opacityOf(row(page, "other")), "row faded").toBeLessThan(1);
  expect(await opacityOf(row(page, "app")), "row kept").toBe(1);
  expect(await opacityOf(nodesOf(page, "entrypoint")), "entrypoint kept").toBe(1);
});

// An edge into a row the search drops leads nowhere kept: it fades with the row.
test("the search fades the edges into and out of the rows it drops", async ({ page }) => {
  await openWith(page, twoHosts);
  const edges = page.locator("#edges .edge");

  await search(page).fill("app");

  await expect.poll(async () => (await Promise.all((await edges.all()).map(opacityOf))).toSorted(), "other's two edges faded").toEqual([0.45, 0.45, 1, 1]);
});

// A faded row still selects, but its card is hidden: the panel says why instead of showing nothing.
test("selecting a row the search drops says its host is hidden, until the search keeps it", async ({ page }) => {
  await openWith(page, twoHosts);
  await search(page).fill("app");
  const note = page.locator("#pane-exposure").getByRole("status");

  await row(page, "other").click();

  await expect(note).toHaveText("Hidden by the search or At-risk hosts only: other.example");
  await search(page).fill("");
  await expect(note).toBeHidden();
});

// Enough hosts that the panel scrolls, other.example's card among the first.
const manyHosts = {
  nodes: [
    ...twoHosts.nodes,
    ...Array.from({ length: 30 }, (_, i) => ({
      id: `router:z${String(i)}`,
      kind: "router",
      name: `z${String(i)}`,
      status: "enabled",
      hosts: [`z${String(i)}.example`],
      ways: [{ entryPoint: "entrypoint:web", guard: "none" }],
    })),
  ],
  edges: [...twoHosts.edges, ...Array.from({ length: 30 }, (_, i) => ({ from: "entrypoint:web", to: `router:z${String(i)}` }))],
};

test("the note on a hidden host comes into view, wherever the panel was scrolled", async ({ page }) => {
  await openWith(page, manyHosts);
  await search(page).fill("z");
  await hostCard(page, "z29.example").scrollIntoViewIfNeeded();
  const note = page.locator("#pane-exposure").getByRole("status");

  await row(page, "other").click();

  await expect(note).toHaveText("Hidden by the search or At-risk hosts only: other.example");
  await expect(note).toBeInViewport();
});

// A refresh draws new rows and cards: the search still typed must still apply.
test("a refresh keeps the search's filtering", async ({ page }) => {
  await openWith(page, twoHosts);
  await search(page).fill("app");

  await refreshGraph(page);

  await expect(hostCard(page, "other.example")).toBeHidden();
  await expect.poll(() => opacityOf(row(page, "other")), "row faded").toBeLessThan(1);
});

// app has a warning; other is behind a login, so nothing flags it.
const withWarning = {
  ...twoHosts,
  nodes: twoHosts.nodes.map((node) => (node.id === "router:other" ? { ...node, ways: [{ entryPoint: "entrypoint:web", guard: "login" }] } : node)),
  findings: [{ level: "warning", node: "router:app", title: "Tried before a login" }],
};

test("at-risk hosts only keeps the hosts with an error or a warning, and toggles back", async ({ page }) => {
  await openWith(page, withWarning);
  const toggle = page.getByRole("button", { name: "At-risk hosts only" });

  await toggle.click();

  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(hostCard(page, "app.example")).toBeVisible();
  await expect(hostCard(page, "other.example")).toBeHidden();

  await toggle.click();

  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(hostCard(page, "other.example")).toBeVisible();
});

test("/ focuses the search, Escape clears it and the selection", async ({ page }) => {
  await openWithAppSelected(page);

  await page.keyboard.press("/");
  await page.keyboard.type("other");
  await expect(search(page)).toHaveValue("other");
  await page.keyboard.press("Escape");

  await expect(search(page)).toHaveValue("");
  await expect(search(page)).not.toBeFocused();
  await expect(hostCard(page, "app.example")).toBeVisible();
  await expectNothingSelected(page);
});

test("1, 2 and 3 switch the tabs; on Trace, / focuses the URL", async ({ page }) => {
  await openWith(page, twoHosts);
  const tab = (name: string): Locator => page.getByRole("tab", { name });

  await page.keyboard.press("2");
  await expect(tab("Lanes")).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("3");
  await expect(tab("Trace")).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("/");
  await expect(page.getByRole("textbox", { name: "URL" })).toBeFocused();
  await page.keyboard.press("Escape");
  await page.keyboard.press("1");
  await expect(tab("Exposure")).toHaveAttribute("aria-selected", "true");
});

test("the header controls name their keys for assistive technology", async ({ page }) => {
  await openWith(page, twoHosts);

  await expect(search(page)).toHaveAttribute("aria-keyshortcuts", "/");
  await expect(page.getByRole("button", { name: "At-risk hosts only" })).toHaveAttribute("aria-keyshortcuts", "a");
  await expect(page.locator("#refresh")).toHaveAttribute("aria-keyshortcuts", "r");
  await expect(themeButton(page)).toHaveAttribute("aria-keyshortcuts", "d");
});

test("a toggles at-risk hosts only and r reloads, as their buttons do", async ({ page }) => {
  await openWith(page, withWarning);

  await page.keyboard.press("a");
  await expect(page.getByRole("button", { name: "At-risk hosts only" })).toHaveAttribute("aria-pressed", "true");
  await expect(hostCard(page, "other.example")).toBeHidden();

  const reload = page.waitForRequest("**/api/graph", { timeout: 5000 });
  await page.keyboard.press("r");
  await reload;
});

const hostName = (page: Page, host: string): Locator => hostCard(page, host).getByRole("button", { name: host, exact: true });

test("j and k select the next and previous host shown, focusing its card", async ({ page }) => {
  await openWith(page, twoHosts);

  await page.keyboard.press("j");
  await expect(hostName(page, "app.example")).toBeFocused();
  await expectSelected(page, "app", "other");
  await page.keyboard.press("j");
  await expect(hostCard(page, "other.example")).toHaveAttribute("aria-current", "true");
  await page.keyboard.press("k");
  await expect(hostName(page, "app.example")).toBeFocused();
  await expect(hostCard(page, "app.example")).toHaveAttribute("aria-current", "true");
});

test("j skips the hosts the search hides", async ({ page }) => {
  await openWith(page, twoHosts);
  await search(page).fill("other");
  await search(page).blur();

  await page.keyboard.press("j");

  await expect(hostName(page, "other.example")).toBeFocused();
});

test("? opens the help with the keys; Escape closes only the help, keys wait while it is open", async ({ page }) => {
  await openWith(page, twoHosts);
  await search(page).fill("app");
  await search(page).blur();
  const help = page.getByRole("dialog", { name: "Keys" });

  await page.keyboard.press("?");

  await expect(help).toBeVisible();
  await expect(help).toContainText("Next host");
  await page.keyboard.press("j");
  await expect(page.locator('#hosts [aria-current="true"]')).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(help).toBeHidden();
  await expect(search(page)).toHaveValue("app");
});

test("the help button opens the help, its Close button closes it", async ({ page }) => {
  await openWith(page, twoHosts);
  const help = page.getByRole("dialog", { name: "Keys" });

  await page.getByRole("button", { name: "Keys" }).click();
  await expect(help).toBeVisible();
  await help.getByRole("button", { name: "Close" }).click();

  await expect(help).toBeHidden();
});

type Area = { readonly x: number; readonly y: number; readonly width: number; readonly height: number };

const areaOf = async (element: Locator): Promise<Area> => {
  const box = await element.boundingBox();
  expect(box, "not drawn").not.toBeNull();
  return box ?? { x: 0, y: 0, width: 0, height: 0 };
};

// Zooms in at the top left corner, then drags that corner to the bottom right.
const zoomAndDragOff = async (page: Page, area: Area): Promise<void> => {
  await drawing(page).hover({ position: { x: 10, y: 10 } });
  await page.mouse.wheel(0, -600);
  await page.mouse.down();
  await page.mouse.move(area.x + area.width - 10, area.y + area.height - 10, { steps: 5 });
  await page.mouse.up();
};

const isInside = (box: Area, area: Area): boolean => box.x >= area.x && box.x + box.width <= area.x + area.width;

test("+ and - zoom about the middle, 0 fits the graph again", async ({ page }) => {
  await openWith(page, twoHosts);
  const widthOf = async (node: Locator): Promise<number> => (await areaOf(node)).width;
  const app = row(page, "app");
  const fitted = await widthOf(app);

  // A graph this small fits at the largest scale: out first, then in.
  await page.keyboard.press("-");
  await page.keyboard.press("-");
  const zoomedOut = await widthOf(app);
  expect(zoomedOut, "zoomed out").toBeLessThan(fitted);
  await page.keyboard.press("+");
  expect(await widthOf(app), "zoomed in").toBeGreaterThan(zoomedOut);
  await page.keyboard.press("0");
  expect(await widthOf(app), "fitted").toBeCloseTo(fitted, 1);
});

// Zoomed in and dragged off: the selection must come into view.
test("selecting in the panel brings the lit boxes into view", async ({ page }) => {
  await openWith(page, twoHosts);
  const area = await areaOf(drawing(page));
  await zoomAndDragOff(page, area);
  expect(isInside(await areaOf(row(page, "other")), area), "dragged off").toBe(false);

  await hostCard(page, "other.example").getByRole("button", { name: "other.example", exact: true }).click();

  expect(isInside(await areaOf(row(page, "other")), area), "row inside the drawing").toBe(true);
});

const withFinding = {
  ...twoHosts,
  findings: [{ level: "note", node: "router:other", title: "Public without login" }],
};

test("a finding selects its node in the graph", async ({ page }) => {
  await openWith(page, withFinding);

  await page.locator("#findings .finding").getByRole("button").click();

  await expectSelected(page, "other", "app");
});

// Both hosts serve the Internet without a login: one kind of finding, twice.
const withTwoOfAKind = {
  ...twoHosts,
  findings: ["app", "other"].map((name) => ({ level: "note", node: `router:${name}`, title: "Public router without login", detail: "public entrypoints: web" })),
};

test("findings of one kind are one line with their count, opening to a button per node", async ({ page }) => {
  await openWith(page, withTwoOfAKind);
  const group = page.locator("#findings .finding");

  await expect(group).toHaveCount(1);
  await expect(group.locator("summary")).toHaveText("Note Public router without login · 2");
  await group.locator("summary").click();
  await expect(group.getByRole("button")).toHaveText(["app", "other"]);

  await group.getByRole("button", { name: "other" }).click();

  await expectSelected(page, "other", "app");
});

test("the Findings section says what a finding is and how they are ordered", async ({ page }) => {
  await openWith(page, withWarning);

  await expect(page.locator("h2:has-text('Findings') + p")).toHaveText("Something in the routing worth a look: errors first, then warnings, then notes.");
});

test("with no findings the Findings section says so instead of showing an empty list", async ({ page }) => {
  await openWith(page, twoHosts);

  await expect(page.locator("#section-findings .empty-note")).toHaveText("No findings: nothing in the routing needs a look.");
  await expect(page.locator("#findings li")).toHaveCount(0);
  await expect(page.locator("#findings")).toBeHidden();
  await expect(sectionBar(page).getByRole("button", { name: /^Findings/ })).toHaveText("Findings 0");
});

test("with findings the Findings section shows no empty-state line", async ({ page }) => {
  await openWith(page, withWarning);

  await expect(page.locator("#section-findings .empty-note")).toBeHidden();
  await expect(page.locator("#findings li")).toHaveCount(1);
});

const sectionBar = (page: Page): Locator => page.getByRole("navigation", { name: "Exposure sections" });

test("the Exposure pane's bar counts the hosts and findings it lists, as the filter changes them", async ({ page }) => {
  await openWith(page, withWarning);

  await expect(sectionBar(page).getByRole("button")).toHaveText(["Hosts 2", "Findings 1"]);
  await search(page).fill("other");
  await expect(sectionBar(page).getByRole("button")).toHaveText(["Hosts 1", "Findings 1"]);
  await search(page).fill("nothing matches");
  await expect(sectionBar(page).getByRole("button")).toHaveText(["Hosts 0", "Findings 1"]);
});

// Enough hosts that the findings are far below them.
const manyHostsWithFinding = { ...manyHosts, findings: withWarning.findings };

[{ width: 1280, height: 720 }, { width: 390, height: 740 }].forEach((viewport) => {
  test(`at ${String(viewport.width)}px the section bar stays in view while the pane scrolls`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openWith(page, manyHostsWithFinding);

    await page.locator("#findings li").scrollIntoViewIfNeeded();

    await expect(sectionBar(page)).toBeInViewport({ ratio: 1 });
  });
});

const sectionButton = (page: Page, name: "Hosts" | "Findings"): Locator => sectionBar(page).getByRole("button", { name: new RegExp(`^${name}`) });
const heading = (page: Page, name: string): Locator => page.locator("#pane-exposure").getByRole("heading", { name });

// How far below the bar the element starts; negative when the bar covers it.
const gapBelowBar = async (page: Page, element: Locator): Promise<number> =>
  ((await element.boundingBox())?.y ?? Number.NaN) - (await sectionBar(page).evaluate((bar) => bar.getBoundingClientRect().bottom));

[{ width: 1280, height: 720 }, { width: 390, height: 740 }].forEach((viewport) => {
  test(`at ${String(viewport.width)}px the section bar jumps to a section by keyboard`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openWith(page, manyHostsWithFinding);

    await sectionButton(page, "Findings").press("Enter");

    await expect(page.locator("#findings li")).toBeInViewport({ ratio: 1 });

    await sectionButton(page, "Hosts").press("Enter");

    await expect(heading(page, "Hosts, worst first")).toBeInViewport({ ratio: 1 });
    expect(await gapBelowBar(page, heading(page, "Hosts, worst first")), "not under the bar").toBeGreaterThanOrEqual(0);
  });
});

// The names of the bar's buttons that assistive technology hears as current.
const currentOf = (page: Page): Promise<readonly string[]> => sectionBar(page).locator("[aria-current=true]").allInnerTexts();

[{ width: 1280, height: 720 }, { width: 390, height: 740 }].forEach((viewport) => {
  test(`at ${String(viewport.width)}px the section bar marks the section scrolled to`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openWith(page, manyHostsWithFinding);
    await expect.poll(() => currentOf(page)).toEqual(["Hosts 32"]);

    await page.locator("#findings li").scrollIntoViewIfNeeded();
    await expect.poll(() => currentOf(page)).toEqual(["Findings 1"]);

    await hostCard(page, "z1.example").scrollIntoViewIfNeeded();
    await expect.poll(() => currentOf(page)).toEqual(["Hosts 32"]);
  });
});

// Nothing to scroll once the filter leaves a host or two: the hosts are current again.
test("the section bar marks the hosts again when filtering leaves nothing to scroll", async ({ page }) => {
  await openWith(page, manyHostsWithFinding);
  await sectionButton(page, "Findings").click();
  await expect.poll(() => currentOf(page)).toEqual(["Findings 1"]);

  await search(page).fill("z29");

  await expect.poll(() => currentOf(page)).toEqual(["Hosts 1"]);
});

[{ width: 1280, height: 720 }, { width: 390, height: 740 }].forEach((viewport) => {
  test(`at ${String(viewport.width)}px a host selected in the graph from further down is not left under the section bar`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openWith(page, manyHostsWithFinding);
    await page.locator("#findings li").scrollIntoViewIfNeeded();
    await row(page, "z1").click();

    await expect(row(page, "z1")).toHaveClass(/\blit\b/);
    await expect.poll(() => gapBelowBar(page, hostCard(page, "z1.example"))).toBeGreaterThanOrEqual(0);
  });
});

// The space between each listed item and the next.
const gapsBetween = (items: Locator): Promise<readonly number[]> =>
  items.evaluateAll((all) => {
    const boxes = all.map((item) => item.getBoundingClientRect());
    return boxes.slice(1).map((box, index) => Math.round(box.top - (boxes[index]?.bottom ?? 0)));
  });

test("host cards and findings are spaced alike, a line and more room between the two sections", async ({ page }) => {
  await openWith(page, { ...twoHosts, findings: ["app", "other"].map((name) => ({ level: "note", node: `router:${name}`, title: `About ${name}` })) });

  const cards = await gapsBetween(page.locator("#hosts .host-card"));
  const findings = await gapsBetween(page.locator("#findings .finding"));
  const sections = await gapsBetween(page.locator("#pane-exposure section:not(.host-card)"));

  expect([cards, findings]).toEqual([[8], [8]]);
  expect(sections[0]).toBeGreaterThanOrEqual(16);
  await expect(page.locator("#section-findings")).toHaveCSS("border-top-style", "solid");
});

// A smaller window ends the pane further down, with no scroll to say so.
test("the section bar marks the hosts when a smaller window moves the end away", async ({ page }) => {
  await openWith(page, manyHostsWithFinding);
  await sectionButton(page, "Findings").click();
  await expect.poll(() => currentOf(page)).toEqual(["Findings 1"]);

  await page.setViewportSize({ width: 1280, height: 400 });

  await expect.poll(() => currentOf(page)).toEqual(["Hosts 32"]);
});

// The bar findings have: the list reads alike, and a box says nothing more.
test("a host's risk is a bar down its left side, not a box around it", async ({ page }) => {
  await openWith(page, withWarning);
  const card = hostCard(page, "app.example");

  await expect(card).toHaveCSS("border-left-width", "4px");
  await expect(card).toHaveCSS("border-top-style", "none");
  await expect(card).toHaveCSS("border-right-style", "none");
});

const edgesOf = (element: Locator): Promise<{ readonly top: number; readonly right: number; readonly bottom: number; readonly left: number }> =>
  element.evaluate((node) => {
    const { top, right, bottom, left } = node.getBoundingClientRect();
    return { top, right, bottom, left };
  });

test("a way's Trace button sits beside it, not on a line of its own", async ({ page }) => {
  await openWith(page, twoHosts);
  const way = hostCard(page, "app.example").locator(".via").first();

  const [text, button] = await Promise.all([edgesOf(way.locator("span").first()), edgesOf(way.getByRole("button"))]);

  expect(button.left, "right of the text").toBeGreaterThan(text.right - 1);
  expect(button.top, "level with it").toBeLessThan(text.bottom);
});

// The hosts are what the tab is for; the findings explain them.
test("the Exposure tab lists the hosts before the findings", async ({ page }) => {
  await openWith(page, withFinding);
  const topOf = async (locator: Locator): Promise<number> => (await locator.boundingBox())?.y ?? 0;

  expect(await topOf(page.locator("#hosts")), "hosts above findings").toBeLessThan(await topOf(page.locator("#findings")));
});

test("a Lanes route selects its row in the graph", async ({ page }) => {
  await openWith(page, twoHosts);
  await page.getByRole("tab", { name: "Lanes" }).click();

  await page.locator("#pane-lanes .route").filter({ hasText: "other" }).getByRole("button").click();

  await expectSelected(page, "other", "app");
  await expect(page.getByRole("tab", { name: "Lanes" })).toHaveAttribute("aria-selected", "true");
});

test("the wheel zooms the drawing", async ({ page }) => {
  await openWith(page, chain);
  const before = await nodesOf(page, "router").boundingBox();

  await drawing(page).hover({ position: { x: 5, y: 5 } });
  await page.mouse.wheel(0, 300);

  await expect.poll(async () => (await nodesOf(page, "router").boundingBox())?.width).toBeLessThan(before?.width ?? 0);
});

test("dragging the background pans the drawing", async ({ page }) => {
  await openWith(page, chain);
  const before = await centreXOf(nodesOf(page, "router"));

  await page.mouse.move(5, 300);
  await page.mouse.down();
  await page.mouse.move(105, 300, { steps: 5 });
  await page.mouse.up();

  expect((await centreXOf(nodesOf(page, "router"))) - before).toBeCloseTo(100, 0);
});

// A press whose release the drawing never sees (a context menu takes it):
// moving the mouse afterwards without a button is no drag.
test("moving the mouse with no button held after a lost release doesn't pan", async ({ page }) => {
  await openWith(page, chain);
  const before = await centreXOf(nodesOf(page, "router"));

  await drawing(page).dispatchEvent("pointerdown", { pointerId: 1, isPrimary: true, clientX: 5, clientY: 300, buttons: 1 });
  await page.mouse.move(5, 300);
  await page.mouse.move(105, 300, { steps: 5 });

  expect((await centreXOf(nodesOf(page, "router"))) - before).toBeCloseTo(0, 0);
});

// A router serving the Internet without a login is the main risk: its row says
// so in its border and with a gap chip.
const publicWithoutLogin = {
  ...chain,
  nodes: chain.nodes.map((node) => {
    if (node.kind === "entrypoint") return { ...node, zone: "public" };
    return node.kind === "router" ? { ...node, ways: [{ entryPoint: "entrypoint:web", guard: "none" }] } : node;
  }),
};

// A palette colour as the browser computes it.
const paletteColourOf = (page: Page, name: string): Promise<string> =>
  page.evaluate((variable) => {
    const probe = document.body.appendChild(document.createElement("i"));
    probe.style.setProperty("color", `var(${variable})`);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  }, name);

const dangerOf = (page: Page): Promise<string> => paletteColourOf(page, "--danger");

// The header says what matters first: how many hosts the Internet reaches, the ones without a login in red.
test("the status sums up the exposure, the hosts without a login in red", async ({ page }) => {
  await openWith(page, publicWithoutLogin);

  await expect(page.locator("#status")).toHaveText("1 host reachable from the internet, 1 without a login. 0 findings.");
  await expect(page.locator("#status strong")).toHaveText("1 without a login");
  expect(await page.locator("#status strong").evaluate((node) => getComputedStyle(node).color)).toBe(await dangerOf(page));
});

// The panel agrees with the graph: a note about a red row is red too, its level word included.
test("a finding about a router drawn as a danger has a danger bar and level word", async ({ page }) => {
  await openWith(page, { ...publicWithoutLogin, findings: [{ level: "note", node: "router:app", title: "Public router without login" }] });
  const finding = page.locator("#findings .finding");
  const danger = await dangerOf(page);

  expect(await finding.evaluate((node) => getComputedStyle(node).borderLeftColor), "bar").toBe(danger);
  await expect(finding.locator(".level")).toHaveText("Note");
  expect(await finding.locator(".level").evaluate((node) => getComputedStyle(node).color), "level word").toBe(danger);
});

test("a router serving the Internet without a login is drawn as a danger", async ({ page }) => {
  await openWith(page, publicWithoutLogin);

  const router = nodesOf(page, "router");
  await expect(router).toHaveClass(/\brisk-danger\b/);
  await expect(router).toContainText("no login");
});

// The focus ring outranks the border a box's kind or risk gives it.
test("a focused entrypoint or risky router shows the focus ring", async ({ page }) => {
  await openWith(page, publicWithoutLogin);
  const focusColour = await paletteColourOf(page, "--focus");

  expect(await focusedStrokeOf(nodesOf(page, "entrypoint")), "entrypoint").toBe(focusColour);
  expect(await focusedStrokeOf(nodesOf(page, "router")), "router").toBe(focusColour);
});

const focusedStrokeOf = async (node: Locator): Promise<string> => {
  await node.focus();
  return node.locator(":first-child").evaluate((box) => getComputedStyle(box).stroke);
};

// Findings come with Traefik's reasons; the "<b>bold</b>" middleware name
// (e2e/dynamic.yaml) must arrive as literal text.
test("the Exposure tab lists findings, Traefik's errors as text", async ({ page }) => {
  await openLoaded(page);

  const findings = page.locator("#findings");
  await expect(findings).toContainText("hell@file");
  await expect(findings).toContainText('middleware "<b>bold</b>@file" does not exist');
  await expect(findings.locator("b")).toHaveCount(0);
});

// The entrypoint's own middleware runs first: a chip badged ep, before the router's.
const publicWithEntryPointMiddleware = {
  ...publicWithoutLogin,
  nodes: publicWithoutLogin.nodes.map((node) =>
    node.kind === "router" ? { ...node, middlewares: ["headers@file"], entryPointMiddlewares: 1 } : node,
  ),
};

test("the Exposure tab lists each host with its risk, its ways in and their gates", async ({ page }) => {
  await openWith(page, publicWithEntryPointMiddleware);

  const card = page.locator("#hosts .host-card");
  await expect(card).toHaveClass(/\brisk-danger\b/);
  await expect(card).toContainText("any host");
  await expect(card).toContainText("Internet, web");
  await expect(card.locator(".chip.ep")).toContainText("headers");
  await expect(card.locator(".chip.gap")).toContainText("no login");
});

// Lanes: each entrypoint's routers as Traefik tries them, with priority and rule as text.
const chainWithRule = {
  ...chain,
  nodes: chain.nodes.map((node) =>
    node.kind === "router" ? { ...node, rule: "Host(`<b>app</b>.example`)", priority: "1000", tls: true } : node,
  ),
};

test("the Lanes tab lists each entrypoint's routers with priority, rule and notes", async ({ page }) => {
  await openWith(page, chainWithRule);

  await page.getByRole("tab", { name: "Lanes" }).click();

  const lane = page.locator("#pane-lanes .lane");
  await expect(lane.locator("h3")).toContainText("web");
  const route = lane.locator(".route");
  await expect(route.locator(".priority")).toHaveText("Priority 1000");
  await expect(route).toContainText("1000");
  await expect(route).toContainText("Host(`<b>app</b>.example`)");
  await expect(route).toContainText("TLS");
  await expect(route.locator("b")).toHaveCount(0);
});

// Just below MaxInt64, where Traefik's own routers sit.
test("a very large priority is shown as an expression and read as the number, and the tab says what it is", async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 800 });
  await openWith(page, {
    nodes: chainWithRule.nodes.map((node) => (node.kind === "router" ? { ...node, priority: "9223372036854775806" } : node)),
    edges: chain.edges,
  });

  await page.getByRole("tab", { name: "Lanes" }).click();

  await expect(page.locator("#pane-lanes .priority-note")).toHaveText(
    "Traefik tries routers top to bottom, and the first match wins. The number is the router's priority. Unset, it's the rule's length.",
  );
  const priority = page.locator("#pane-lanes .route .priority");
  await expect(priority.locator("[aria-hidden]")).toHaveText("2⁶³−2");
  await expect(priority.locator(".sr-only")).toHaveText("Priority 9223372036854775806");
  expect(await linesOf(priority.locator("[aria-hidden]")), "one line").toBe(1);
});

test("a Lanes entry that redirects says where first, and disabled routers sit under their own heading", async ({ page }) => {
  await openWith(page, {
    nodes: [
      { id: "entrypoint:plain", kind: "entrypoint", name: "plain", redirectTo: "entrypoint:web" },
      ...chain.nodes,
      { id: "router:off", kind: "router", name: "off", status: "disabled" },
    ],
    edges: [...chain.edges, { from: "entrypoint:web", to: "router:off" }],
  });

  await page.getByRole("tab", { name: "Lanes" }).click();

  const lanes = page.locator("#pane-lanes .lane");
  await expect(lanes.filter({ hasText: "plain" }).locator(".redirect")).toHaveText("Redirects everything to web");
  await expect(lanes.filter({ hasText: "web" }).locator(".route, .disabled-heading")).toHaveText([/app/, "Disabled", /off/]);
});

// Trace: where a URL arriving on an entrypoint goes, as /api/trace says.
const traced = {
  hops: [
    {
      entryPoint: "entrypoint:web",
      outcome: "routed",
      entryPointMiddlewares: ["<i>headers</i>@file"],
      routers: [{ router: "router:<b>app</b>", middlewares: ["strip@file"] }],
      service: "service:app",
      servers: ["http://10.0.0.2:80"],
      candidates: ["router:by-header@file"],
    },
  ],
};

const routeTrace = async (page: Page): Promise<void> => {
  await page.route("**/api/trace?**", (route) => route.fulfill({ json: traced }));
};

const traceOn = async (page: Page, entryPoint: string, url: string): Promise<void> => {
  await page.getByRole("tab", { name: "Trace" }).click();
  await page.getByLabel("Entrypoint").selectOption({ label: entryPoint });
  await page.getByLabel("URL").fill(url);
  await page.getByRole("button", { name: "Trace", exact: true }).click();
};

// lan has no routers, so the graph draws it below web, though it comes first by name.
test("the Trace tab offers the graph's entrypoints, top to bottom as drawn", async ({ page }) => {
  await openWith(page, { ...chain, nodes: [...chain.nodes, { id: "entrypoint:lan", kind: "entrypoint", name: "lan" }] });

  await page.getByRole("tab", { name: "Trace" }).click();

  await expect(page.getByLabel("Entrypoint").locator("option")).toHaveText([/web/, /lan/]);
});

test("a trace that finds no router is shown as a warning, one stopped on purpose as a note", async ({ page }) => {
  await openWith(page, chain);
  const answer = async (outcome: string): Promise<void> => {
    await page.route("**/api/trace?**", (route) => route.fulfill({ json: { hops: [{ entryPoint: "entrypoint:web", outcome, rejectedBy: "x" }] } }));
  };

  await answer("not found");
  await traceOn(page, "web · Unknown reach", "http://app.example/");
  await expect(page.locator("#trace-result .hop")).toHaveClass(/tone-warn/);

  await answer("rejected");
  await page.getByRole("button", { name: "Trace", exact: true }).click();
  await expect(page.locator("#trace-result .hop")).toHaveClass(/tone-note/);
});

test("the Trace tab asks Go where the URL goes on the chosen entrypoint", async ({ page }) => {
  await openWith(page, chain);
  const asked = page.waitForRequest("**/api/trace?**");
  await page.route("**/api/trace?**", (route) => route.fulfill({ json: traced }));

  await traceOn(page, "web · Unknown reach", "http://app.example/a b");

  const query = new URL((await asked).url()).searchParams;
  expect([query.get("entrypoint"), query.get("url")]).toEqual(["web", "http://app.example/a b"]);
});

test("the Trace tab shows the verdict and the path taken, Traefik's names as text", async ({ page }) => {
  await openWith(page, chain);
  await page.route("**/api/trace?**", (route) => route.fulfill({ json: traced }));

  await traceOn(page, "web · Unknown reach", "http://app.example/");

  const hop = page.locator("#trace-result .hop");
  await expect(hop.locator(".verdict")).toHaveText("Reaches app");
  await expect(hop.locator(".step")).toHaveText([/web/, /<b>app<\/b>/, /app.*http:\/\/10\.0\.0\.2:80/]);
  await expect(page.locator("#trace-status")).toHaveText("Reaches app.");
  await expect(hop.locator(".chip.ep")).toContainText("<i>headers</i>");
  await expect(hop).toContainText("by-header@file is tried first");
  await expect(hop.locator("b, i")).toHaveCount(0);
});

test("a URL Go rejects shows why, not the trace of before", async ({ page }) => {
  await openWith(page, chain);
  await page.route("**/api/trace?**", (route) => route.fulfill({ json: traced }));
  await traceOn(page, "web · Unknown reach", "http://app.example/");
  await page.unroute("**/api/trace?**");
  await page.route("**/api/trace?**", (route) => route.fulfill({ status: 400, body: "invalid URL" }));

  await traceOn(page, "web · Unknown reach", "http://app.example/");

  await expect(page.locator("#trace-status")).toHaveText("Not traced: the URL or the entrypoint is not valid");
  await expect(page.locator("#trace-result .hop")).toHaveCount(0);
});

test("a trace lights the path it takes in the graph", async ({ page }) => {
  await openWith(page, twoHosts);
  const toApp = { hops: [{ entryPoint: "entrypoint:web", outcome: "routed", routers: [{ router: "router:app" }], service: "service:app" }] };
  await page.route("**/api/trace?**", (route) => route.fulfill({ json: toApp }));

  await traceOn(page, "web · Internet", "http://app.example/");

  await expect(page.locator("#trace-result .verdict")).toHaveText("Reaches app");
  await expectSelected(page, "app", "other");
  await expect(nodesOf(page, "service").filter({ hasText: "app" })).toHaveClass(/\blit\b/);
});

// e2e/dynamic.yaml: timeline on websecure passes /api/v1 on to its child timeline-1955.
test("a trace against the real Traefik follows a parent router to its child", async ({ page }) => {
  await openLoaded(page);
  await page.getByRole("tab", { name: "Trace" }).click();
  const websecure = await page.getByLabel("Entrypoint").locator("option", { hasText: "websecure" }).textContent();

  await traceOn(page, websecure ?? "", "http://lonepine.localhost/api/v1/users");

  const hop = page.locator("#trace-result .hop");
  await expect(hop.locator(".verdict")).toHaveText("Reaches delorean@file");
  await expect(hop.locator(".step")).toHaveText([/websecure/, /^timeline@file/, /^timeline-1955@file/, /^delorean@file/]);
});

// A host card's way in traces its host: run at once when the URL is exact.
const publicApp = {
  ...publicWithoutLogin,
  nodes: [
    ...publicWithoutLogin.nodes.map((node) => (node.kind === "router" ? { ...node, hosts: ["app.example"] } : node)),
    { id: "service:other", kind: "service", name: "other" },
  ],
};

test("tracing a host card's way in runs the trace of its URL on its entrypoint", async ({ page }) => {
  await openWith(page, publicApp);
  const asked = page.waitForRequest("**/api/trace?**");
  await page.route("**/api/trace?**", (route) => route.fulfill({ json: traced }));

  await page.locator("#hosts .via").getByRole("button", { name: "Trace" }).click();

  const query = new URL((await asked).url()).searchParams;
  expect([query.get("entrypoint"), query.get("url")]).toEqual(["web", "http://app.example/"]);
  await expect(page.getByRole("tab", { name: "Trace" })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#trace-result .verdict")).toHaveText("Reaches app");
});

test("t traces the selected host's first way in", async ({ page }) => {
  await openWith(page, twoHosts);
  await row(page, "other").click();
  const asked = page.waitForRequest("**/api/trace?**");
  await page.route("**/api/trace?**", (route) => route.fulfill({ json: traced }));

  await page.keyboard.press("t");

  const query = new URL((await asked).url()).searchParams;
  expect([query.get("entrypoint"), query.get("url")]).toEqual(["web", "http://other.example/"]);
  await expect(page.getByRole("tab", { name: "Trace" })).toHaveAttribute("aria-selected", "true");
});

test("tracing a way in to any host leaves the host for the user to fill in", async ({ page }) => {
  await openWith(page, publicWithoutLogin);
  await page.route("**/api/trace?**", (route) => route.fulfill({ json: traced }));

  await page.locator("#hosts .via").getByRole("button", { name: "Trace" }).click();

  await expect(page.getByLabel("URL")).toBeFocused();
  await expect(page.getByLabel("URL")).toHaveValue("http:///");
  // A trace says "Tracing…" at once, before the URL field could get the focus.
  await expect(page.locator("#trace-status")).toHaveText("");
  await expect(page.locator("#trace-result .hop")).toHaveCount(0);
});

// Answers traces of slow.example only once released, any other at once.
const holdSlowTraces = async (page: Page): Promise<(value: undefined) => void> => {
  const { promise: released, resolve: release } = Promise.withResolvers<undefined>();
  const other = { hops: [{ entryPoint: "entrypoint:web", outcome: "routed", service: "service:other" }] };
  await page.route("**/api/trace?**", async (route) => {
    const isSlow = route.request().url().includes("slow.example");
    await (isSlow ? released : undefined);
    await route.fulfill({ json: isSlow ? traced : other });
  });
  return release;
};

// Lets the page handle an answer that has arrived.
const settle = async (page: Page): Promise<void> => {
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 100)));
};

test("a slower earlier trace never replaces the trace asked for after it", async ({ page }) => {
  await openWith(page, publicApp);
  const release = await holdSlowTraces(page);
  await traceOn(page, "web · Internet", "http://slow.example/");
  await page.getByRole("tab", { name: "Exposure" }).click();
  await page.locator("#hosts .via").getByRole("button", { name: "Trace" }).click();
  await expect(page.locator("#trace-result .verdict")).toHaveText("Reaches other");
  const slowAnswer = page.waitForResponse(/slow\.example/);

  release(undefined);
  await slowAnswer;
  await settle(page);

  await expect(page.locator("#trace-result .verdict")).toHaveText("Reaches other");
});

test("a trace answered after a refresh is not shown for the new data", async ({ page }) => {
  await openWith(page, publicApp);
  const release = await holdSlowTraces(page);
  await traceOn(page, "web · Internet", "http://slow.example/");
  await refreshGraph(page);
  const slowAnswer = page.waitForResponse(/slow\.example/);

  release(undefined);
  await slowAnswer;
  await settle(page);

  await expect(page.locator("#trace-result .hop")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Trace", exact: true })).toBeEnabled();
});

// The panel beside the graph has three views; one shows at a time.
test("the panel opens on Exposure and a tab switches to its view", async ({ page }) => {
  await openWith(page, chain);
  const tab = (name: string): Locator => page.getByRole("tab", { name });

  await expect(tab("Exposure")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tabpanel")).toHaveAccessibleName("Exposure");

  await tab("Lanes").click();

  await expect(tab("Lanes")).toHaveAttribute("aria-selected", "true");
  await expect(tab("Exposure")).toHaveAttribute("aria-selected", "false");
  await expect(page.getByRole("tabpanel")).toHaveAccessibleName("Lanes");
});

test("the arrow keys move between the tabs and switch the view", async ({ page }) => {
  await openWith(page, chain);

  await page.getByRole("tab", { name: "Exposure" }).focus();
  await page.keyboard.press("ArrowLeft");

  const trace = page.getByRole("tab", { name: "Trace" });
  await expect(trace).toBeFocused();
  await expect(trace).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tabpanel")).toHaveAccessibleName("Trace");
});

const widthOf = async (locator: Locator): Promise<number> => (await locator.boundingBox())?.width ?? 0;

// The graph keeps about two thirds, the panel the rest, beside it.
test("on a wide screen the graph takes about two thirds, the panel the rest on its right", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 900 });
  await openWith(page, chain);

  const [graph, panel] = [page.locator("#graph"), page.locator("#panel")];
  const share = (await widthOf(graph)) / 1500;
  expect(share, "graph share of the width").toBeGreaterThan(0.6);
  expect(share, "graph share of the width").toBeLessThan(0.7);
  expect((await panel.boundingBox())?.x ?? 0, "panel right of the graph").toBeGreaterThanOrEqual(await widthOf(graph));
});

type Box = { x: number; y: number; width: number; height: number };

const boxOf = async (locator: Locator): Promise<Box> => {
  const box = await locator.boundingBox();
  expect(box, "not drawn").not.toBeNull();
  return box ?? { x: 0, y: 0, width: 0, height: 0 };
};

// The boxes look alike at a glance: the legend, opened from the graph's upper left, tells them apart.
const nodesUnder = (page: Page, area: Area): Promise<number> =>
  page.locator("#nodes .node").evaluateAll(
    (nodes, at) =>
      nodes.filter((node) => {
        const box = node.getBoundingClientRect();
        return box.left < at.x + at.width && box.right > at.x && box.top < at.y + at.height && box.bottom > at.y;
      }).length,
    area,
  );

const legendButton = (page: Page): Locator => page.locator("#graph-bar").getByRole("button", { name: "Legend" });
const legendDialog = (page: Page): Locator => page.getByRole("dialog", { name: "Legend" });

test("a Legend button at the graph's upper left opens a dialog with the kinds of boxes, a separator and the chips", async ({ page }) => {
  await openWith(page, chain);

  const [button, graph] = await Promise.all([boxOf(legendButton(page)), boxOf(page.locator("#graph"))]);
  expect(button.x - graph.x, "at the left").toBeLessThan(40);
  expect(button.y - graph.y, "at the top").toBeLessThan(40);
  expect((await boxOf(drawing(page))).y, "the drawing starts at the graph's top: the button floats over it").toBe(graph.y);
  expect(await nodesUnder(page, button), "no box under the button at the first fit").toBe(0);
  await legendButton(page).click();

  const legend = legendDialog(page);
  await expect(legend).toBeVisible();
  await Promise.all(["Entrypoint", "Router with its middleware gates", "Service", "Placeholder: never receives requests"].map((kind) => expect(legend).toContainText(kind)));
  await Promise.all(chipMeanings.map(([chip, meaning]) => expect(legend.locator("li", { hasText: meaning }).getByText(chip, { exact: true })).toBeVisible()));
  await expect(legend.getByRole("separator")).toHaveCount(1);
});

const chipMeanings: readonly (readonly [string, string])[] = [
  ["allow", "IP allow-list"],
  ["ban", "Ban list"],
  ["login", "Login (forward or basic auth)"],
  ["redirect", "Redirect"],
  ["missing", "Middleware Traefik doesn't have"],
  ["no login", "No login on this way in"],
  ["no login", "No login, reachable from the Internet"],
  ["twice", "Runs twice (entrypoint and router)"],
  ["ep", "Set on the entrypoint: applies to every router on it"],
];

const chipLocators = (page: Page): readonly Locator[] => chipMeanings.map(([chip]) => page.locator("#legend-dialog .chip", { hasText: chip }).first());

test("the legend's texts start at one position, right-aligned markers before them", async ({ page }) => {
  await openWith(page, chain);
  await page.keyboard.press("l");

  const items = legendDialog(page).locator("li");
  const textStarts = await items.evaluateAll((all) =>
    all.map((item) => {
      const range = document.createRange();
      range.setStart(item.lastChild ?? item, 0);
      range.selectNodeContents(item.lastChild ?? item);
      return Math.round(range.getBoundingClientRect().left);
    }),
  );
  const markerEnds = await items.evaluateAll((all) => all.map((item) => Math.round((item.firstElementChild?.getBoundingClientRect().right ?? 0))));

  expect(new Set(textStarts).size, "one start for all texts").toBe(1);
  expect(new Set(markerEnds).size, "markers end at one edge").toBe(1);
});

test("with a keyboard the header has no Legend button: the graph has it", async ({ page }) => {
  await openWith(page, chain);

  await expect(page.locator("header").getByRole("button", { name: "Legend" })).toBeHidden();
});

test("the legend names its two groups with headings, and the dialog is no narrower than 26rem", async ({ page }) => {
  await openWith(page, chain);
  await page.keyboard.press("l");

  const legend = legendDialog(page);
  await expect(legend.getByRole("heading", { level: 3, name: "Boxes" })).toBeVisible();
  await expect(legend.getByRole("heading", { level: 3, name: "Middleware chips" })).toBeVisible();
  expect((await boxOf(legend)).width).toBeGreaterThanOrEqual(26 * 16);
});

test("l opens the legend; keys wait while it is open, Escape and Close close it", async ({ page }) => {
  await openWith(page, twoHosts);
  await search(page).fill("app");
  await search(page).blur();

  await page.keyboard.press("l");
  await expect(legendDialog(page)).toBeVisible();
  await page.keyboard.press("j");
  await expect(page.locator('#hosts [aria-current="true"]')).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(legendDialog(page)).toBeHidden();
  await expect(search(page)).toHaveValue("app");

  await legendButton(page).click();
  await legendDialog(page).getByRole("button", { name: "Close" }).click();
  await expect(legendDialog(page)).toBeHidden();
});

test("the Keys dialog lists the keys only, with l for the legend", async ({ page }) => {
  await openWith(page, chain);

  await page.keyboard.press("?");

  const help = page.getByRole("dialog", { name: "Keys" });
  await expect(help).toContainText("Legend");
  await expect(help.locator(".chip")).toHaveCount(0);
  await expect(help.getByRole("heading", { name: "Middleware chips" })).toHaveCount(0);
});

const dialogOpeners: readonly (readonly [string, string])[] = [
  ["Keys", "?"],
  ["Legend", "l"],
];

dialogOpeners.forEach(([name, key]) => {
  test(`a click outside the ${name} dialog closes it; a click inside does not`, async ({ page }) => {
    await openWith(page, chain);
    const dialog = page.getByRole("dialog", { name });
    await page.keyboard.press(key);
    await expect(dialog).toBeVisible();

    await dialog.getByRole("heading", { level: 2 }).click();
    await expect(dialog).toBeVisible();
    await page.mouse.click(2, 2);
    await expect(dialog).toBeHidden();
  });

  test(`at 320px the ${name} dialog keeps space of at least 24px to both sides`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await openWith(page, chain);
    await page.keyboard.press(key);

    const box = await boxOf(page.getByRole("dialog", { name }));
    expect(box.x, "left").toBeGreaterThanOrEqual(24);
    expect(320 - (box.x + box.width), "right").toBeGreaterThanOrEqual(24);
  });
});

test("the keys in the Keys dialog have 6px between their rows, as the legend's", async ({ page }) => {
  await openWith(page, chain);
  await page.keyboard.press("?");

  const rows = await page.getByRole("dialog", { name: "Keys" }).locator("dt").evaluateAll((all) => all.map((key) => key.getBoundingClientRect()));
  const gaps = rows.slice(1).map((row, i) => Math.round(row.top - (rows[i]?.bottom ?? 0)));
  expect(Math.min(...gaps)).toBeGreaterThanOrEqual(6);
});

test("the Keys dialog is as wide as the legend and right-aligns its keys before one text column", async ({ page }) => {
  await openWith(page, chain);
  await page.keyboard.press("?");

  const help = page.getByRole("dialog", { name: "Keys" });
  expect((await boxOf(help)).width).toBeGreaterThanOrEqual(26 * 16);
  const keyEnds = await help.locator("dt").evaluateAll((all) => all.map((key) => Math.round(key.getBoundingClientRect().right)));
  expect(new Set(keyEnds).size, "keys end at one edge").toBe(1);
});

test.describe("on a touch screen", () => {
  test.use({ hasTouch: true, isMobile: true });

  test("the header has a Legend button instead of Keys, and the graph's own button is gone", async ({ page }) => {
    await openWith(page, chain);

    await expect(page.locator("header #help")).toBeHidden();
    await expect(legendButton(page)).toBeHidden();
    await page.locator("header").getByRole("button", { name: "Legend" }).tap();

    await expect(legendDialog(page)).toBeVisible();
    await expect(legendDialog(page)).toBeInViewport({ ratio: 1 });
  });
});

// A build without a release version, as the app under test is.
const identity = "Graefik dev, not affiliated with Traefik Labs";
const projectLinks = [
  ["Source (AGPL-3.0-or-later)", "https://github.com/JeuJeus/graefik"],
  ["Report an issue", "https://github.com/JeuJeus/graefik/issues/new/choose"],
] as const;

// A link out of the page: a new tab that gets neither the page nor its address.
const expectOpensInNewTab = async (link: Locator, href: string): Promise<void> => {
  await expect(link).toHaveAttribute("href", href);
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", "noopener noreferrer");
};

const expectProjectLinks = async (links: Locator): Promise<void> => {
  await Promise.all(projectLinks.map(([name, href]) => expectOpensInNewTab(links.filter({ hasText: name }), href)));
};

// The page footer and the sheet's copy of it must say the same.
const expectAbout = async (about: Locator): Promise<void> => {
  await expect(about.locator(".identity")).toHaveText(identity);
  await expect(about.getByRole("link")).toHaveText(projectLinks.map(([name]) => name));
  await expectProjectLinks(about.getByRole("link"));
};

// What Graefik is and where to go, said once and quietly, without taking the graph's room.
test("from a tablet up, a footer below the graph and the panel names Graefik on the left, its links on the right, and nothing scrolls the page", async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 700 });
  await openWith(page, chain);

  const footer = page.getByRole("contentinfo");
  await expectAbout(footer);
  const [graph, panel, below] = [await boxOf(page.locator("#graph")), await boxOf(page.locator("#panel")), await boxOf(footer)];
  expect(below.y, "below the graph and the panel").toBeGreaterThanOrEqual(Math.max(graph.y + graph.height, panel.y + panel.height));
  expect(below.y + below.height, "at the bottom of the window").toBeCloseTo(700, 0);
  expect(await page.evaluate(() => document.documentElement.scrollHeight), "no page scroll").toBe(700);
  const [named, links] = [await boxOf(footer.locator(".identity")), await boxOf(footer.locator(".project-links"))];
  expect(named.x, "name on the left").toBeCloseTo(20, 0);
  expect(links.x + links.width, "links on the right").toBeCloseTo(980, 0);
  expect(links.y, "on one line").toBeCloseTo(named.y, 0);
});

test("the footer's links open the source and a new issue in a new tab, without handing them the page", async ({ page }) => {
  await openWith(page, chain);

  await expectProjectLinks(page.getByRole("contentinfo").getByRole("link"));
});

test("a release version links to its release notes", async ({ page }) => {
  await page.route("**/api/version", (route) => route.fulfill({ json: { version: "v1.2.3" } }));
  await openWith(page, chain);

  const footer = page.getByRole("contentinfo");
  await expect(footer.locator(".identity")).toHaveText("Graefik v1.2.3, not affiliated with Traefik Labs");
  await expectOpensInNewTab(footer.getByRole("link", { name: "v1.2.3" }), "https://github.com/JeuJeus/graefik/releases/tag/v1.2.3");
});

// On a phone a footer would take the graph's room: the same lines close the sheet instead, scrolling with it.
(["Exposure", "Lanes", "Trace"] as const).forEach((tab) => {
  test(`on a phone the footer's lines end the sheet's ${tab} content, and no footer sits below the page`, async ({ page }) => {
    await page.setViewportSize({ width: 400, height: 800 });
    await openWith(page, manyHosts);
    await page.getByRole("tab", { name: tab }).click();

    const sheetAbout = page.locator("#panel .about");
    await expectAbout(sheetAbout);
    const content = await boxOf(page.getByRole("tabpanel"));
    expect((await boxOf(sheetAbout)).y, "after the tab's content").toBeGreaterThanOrEqual(content.y + content.height);
    await sheetAbout.scrollIntoViewIfNeeded();
    await expect(sheetAbout).toBeInViewport();
    await expect(page.getByRole("contentinfo")).toBeHidden();
  });
});

test("on a phone the footer's lines come into view only at the end of a long tab", async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 800 });
  await openWith(page, manyHosts);

  const sheetAbout = page.locator("#panel .about");
  await expectAbout(sheetAbout);
  await expect(sheetAbout).not.toBeInViewport();
});

// Where a line's text is, not its box: a block spans the width whatever its alignment.
const textBoxOf = (line: Locator): Promise<Box> =>
  line.evaluate((node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    const { x, y, width, height } = range.getBoundingClientRect();
    return { x, y, width, height };
  });

test("on a phone the sheet's two footer lines are centred, with room between them", async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 800 });
  await openWith(page, chain);

  const sheetAbout = page.locator("#panel .about");
  await sheetAbout.scrollIntoViewIfNeeded();
  const [named, links] = [await textBoxOf(sheetAbout.locator(".identity")), await textBoxOf(sheetAbout.locator(".project-links"))];
  expect(named.x + named.width / 2, "name centred").toBeCloseTo(200, 0);
  expect(links.x + links.width / 2, "links centred").toBeCloseTo(200, 0);
  expect(links.y - (named.y + named.height), "room between the lines").toBeGreaterThanOrEqual(6);
});

// On a phone the panel is a bottom sheet under the graph; its handle pulls it up.
test("on a narrow screen the panel is a bottom sheet its handle expands", async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 800 });
  await openWith(page, chain);
  const [panel, handle] = [page.locator("#panel"), page.getByRole("button", { name: "Details" })];

  const sheet = await boxOf(panel);
  expect(sheet.width, "full width").toBe(400);
  expect(sheet.height, "42 % of the height").toBeCloseTo(336, -1);
  expect(sheet.y + sheet.height, "at the bottom").toBeCloseTo(800, 0);
  await expect(handle).toHaveAttribute("aria-expanded", "false");
  expect((await boxOf(handle)).height, "a target of at least 28px").toBeGreaterThanOrEqual(28);

  await handle.click();

  await expect(handle).toHaveAttribute("aria-expanded", "true");
  await expect.poll(async () => (await panel.boundingBox())?.height).toBeGreaterThan(600);
});

test("the expanded sheet leaves the header and its buttons uncovered", async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 800 });
  await openWith(page, chain);

  await page.getByRole("button", { name: "Details" }).click();

  const header = await boxOf(page.locator("header"));
  expect((await boxOf(page.locator("#panel"))).y).toBeGreaterThanOrEqual(header.y + header.height);
  await expect(page.locator("#refresh")).toBeEnabled();
  await page.locator("#refresh").click({ trial: true });
});

test("on a wide screen the panel has no sheet handle", async ({ page }) => {
  await openWith(page, chain);

  await expect(page.getByRole("button", { name: "Details" })).toBeHidden();
});

const answer502 = (route: Route): Promise<void> => route.fulfill({ status: 502, body: "routing data unavailable" });

// The page shows one generic message; the console says why, for debugging.
([
  ["the app answers 502", answer502, "HTTP 502"],
  ["the request fails", (route: Route) => route.abort("connectionrefused"), "Failed to fetch"],
  ["the app answers JSON of the wrong shape", (route: Route) => route.fulfill({ json: {} }), "unexpected shape"],
] as const).forEach(([failure, handle, reason]) => {
  test(`reports unavailable routing data when ${failure}`, async ({ page }) => {
    await page.route("**/api/graph", handle);

    await openApp(page, "/");

    await expect(page.locator("#status")).toHaveText("Routing data unavailable");
    await expect.poll(() => warnings(page)).toContainEqual(expect.stringContaining(reason));
  });
});

const warnings = async (page: Page): Promise<readonly string[]> =>
  (await page.consoleMessages()).filter((m) => m.type() === "warning").map((m) => m.text());

// Old data must not pass for current: after a failed refresh nothing stale stays visible.
test("a failed refresh clears the graph, the findings and the hosts", async ({ page }) => {
  await openLoaded(page);
  await page.route("**/api/graph", answer502);

  await page.locator("#refresh").click();

  await expect(page.locator("#status")).toHaveText("Routing data unavailable");
  await expect(page.locator("#findings li")).toHaveCount(0);
  await expect(page.locator("#hosts .host-card")).toHaveCount(0);
  await expect(nodesOf(page), "graph still drawn").toHaveCount(0);
});

// The selected boxes may be gone after a reload: the selection must not stay.
test("a refresh clears the selection", async ({ page }) => {
  await openWithAppSelected(page);

  await page.route("**/api/graph", answer502);
  await page.locator("#refresh").click();

  await expect(page.locator("#status")).toHaveText("Routing data unavailable");
  await expectNothingSelected(page);
});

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
};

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
[1101, 1200, 1300, 1400].forEach((width) => {
  test(`at ${String(width)}px the header stays one row with the Snapshot button shown`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    await openLoaded(page);
    await page.locator("#snapshot-open").evaluate((button) => {
      button.removeAttribute("hidden");
    });

    expect(await rowsOf(page.locator(".actions > button:visible")), "button rows").toBe(1);
  });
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

const themeButton = (page: Page): Locator => page.getByRole("button", { name: /^Theme: / });

// Dark when the page's ground is closer to black than to white.
const isDark = (page: Page): Promise<boolean> =>
  page.locator("body").evaluate((body) => {
    const [red = 0, green = 0, blue = 0] = (getComputedStyle(body).backgroundColor.match(/[\d.]+/g) ?? []).map(Number);
    return red + green + blue < (3 * 255) / 2;
  });

// Clicks the theme button once, to the theme it names; whether the page is dark then.
const chooseTheme = async (page: Page, label: string): Promise<boolean> => {
  await themeButton(page).click();
  await expect(themeButton(page)).toHaveText(label);
  return isDark(page);
};

// Where the label is hidden, the hover shows what the button does and which theme it is on.
test("the theme button's title follows the theme", async ({ page }) => {
  await openLoaded(page);

  await chooseTheme(page, "Theme: light");

  await expect(themeButton(page)).toHaveAttribute("title", "Theme: light");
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

test("the theme button cycles system, light, dark and the page follows", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await openLoaded(page);

  expect(await chooseTheme(page, "Theme: light")).toBe(false);
  expect(await chooseTheme(page, "Theme: dark")).toBe(true);
  expect(await chooseTheme(page, "Theme: system")).toBe(false);
});

test("a light theme stays light on a dark system", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await openLoaded(page);
  expect(await isDark(page), "the system's dark").toBe(true);

  await themeButton(page).click();

  await expect(themeButton(page)).toHaveText("Theme: light");
  expect(await isDark(page)).toBe(false);
});

// A browser may refuse the page its storage: the theme still changes, only it isn't kept.
test("with storage refused the theme button still works, without errors", async ({ page }) => {
  // Settles when the page throws, or with undefined once it closes without having thrown.
  const thrown = page.waitForEvent("pageerror").then(
    (error) => error.message,
    () => undefined,
  );
  await page.addInitScript({ content: refusedStorage });
  await openLoaded(page);

  await themeButton(page).click();

  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.close();
  expect(await thrown).toBeUndefined();
});

const refusedStorage = `Object.defineProperty(window, "localStorage", {
  get() { throw new DOMException("storage refused", "SecurityError"); },
});`;

test("d chooses the next theme, as its button does", async ({ page }) => {
  await openLoaded(page);

  await page.keyboard.press("d");

  await expect(themeButton(page)).toHaveText("Theme: light");
});

test("a chosen theme is kept across a reload, the button naming it", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await openLoaded(page);
  await chooseTheme(page, "Theme: light");
  await chooseTheme(page, "Theme: dark");

  await page.reload();
  await expectLoaded(page);

  await expect(themeButton(page)).toHaveText("Theme: dark");
  expect(await isDark(page)).toBe(true);
});

// Before the app's module runs (it runs after the first paint), so a page
// never flashes the system's theme first: without the module at all here.
test("a chosen theme applies before the app runs", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await openLoaded(page);
  await chooseTheme(page, "Theme: light");
  await chooseTheme(page, "Theme: dark");
  await page.route("**/ui/dist/shell/app.js", (route) => route.abort());

  await page.reload();

  expect(await isDark(page)).toBe(true);
});

const heightsOf = (elements: Locator): Promise<readonly number[]> =>
  elements.evaluateAll((all) => all.map((element) => element.getBoundingClientRect().height));

// The lines an element's text is laid out on, by the tops of its text boxes.
const linesOf = (element: Locator): Promise<number> =>
  element.evaluate((node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    return new Set([...range.getClientRects()].map((box) => Math.round(box.top))).size;
  });

const topsOf = (elements: Locator): Promise<readonly number[]> =>
  elements.evaluateAll((all) => all.map((element) => Math.round(element.getBoundingClientRect().top)));

// The logo is drawn by the stylesheet, not an <img>: the page has no images,
// so any image would be injected markup (see the test on Traefik names).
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

// Above 1100px the header is one bar: title, status, search and buttons
// side by side, no label broken, the status within three lines.
[1101, 1200, 1400].forEach((width) => {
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
    ...Array.from({ length: 480 }, (_, i) => ({
      id: `router:p${String(i)}`,
      kind: "router",
      name: `p${String(i)}`,
      status: "enabled",
      hosts: [`p${String(i)}.example`],
      ways: [{ entryPoint: "entrypoint:web", guard: "none" }],
    })),
  ],
  edges: Array.from({ length: 480 }, (_, i) => ({ from: "entrypoint:web", to: `router:p${String(i)}` })),
};

const expectHeaderRows = async (page: Page, rows: number): Promise<void> => {
  await openWith(page, manyPublicHosts);
  await expect(page.locator("#status")).toContainText("480 hosts");
  expect(await rowsOf(page.locator("header > :visible")), "header rows").toBe(rows);
  expect(await hasNothingRunningOff(page.locator("header")), "nothing runs off").toBe(true);
};

test("with a long status the header is still one row above 1100px, its search readable and the red part whole", async ({ page }) => {
  await page.setViewportSize({ width: 1101, height: 800 });

  await expectHeaderRows(page, 1);
  expect((await page.locator(".search").boundingBox())?.width ?? 0, "search width").toBeGreaterThanOrEqual(110);
  expect(await linesOf(page.locator("#status strong")), "lines of the red part").toBe(1);
});

test("with a long status the header is still three rows (the zones) up to 1100px", async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 800 });

  await expectHeaderRows(page, 3);
});

// Up to 1100px the header is three rows, with a mouse too: the identity, the
// search with its switch, then all buttons on one line.
[641, 700, 768, 899, 1024, 1100].forEach((width) => {
  test(`at ${String(width)}px the header is three rows with the buttons on one line`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    await openLoaded(page);

    expect(await rowsOf(page.locator("header > :visible")), "header rows").toBe(3);
    expect(new Set(await topsOf(page.locator(".actions > button:visible"))).size, "button lines").toBe(1);
  });
});

// A tablet with touch gets the tablet's one row too, not the phone's two.
test.describe("on a touch tablet", () => {
  test.use({ hasTouch: true, isMobile: true });

  [1101, 1280].forEach((width) => {
    test(`at ${String(width)}px the header is one row`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await openLoaded(page);

      expect(await rowsOf(page.locator("header > :visible")), "header rows").toBe(1);
      expect(await hasNothingRunningOff(page.locator("header")), "nothing runs off").toBe(true);
    });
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

// The panel's lists scroll, the page never does: text only read aloud, placed
// absolutely, must not stretch the page past the window.
[{ width: 390, height: 740 }, { width: 1280, height: 720 }].forEach((viewport) => {
  test(`at ${String(viewport.width)}px a long Lanes list doesn't make the page scroll`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openWith(page, manyHosts);
    await page.getByRole("tab", { name: "Lanes" }).click();

    const overflow = await page.evaluate(() => document.documentElement.scrollHeight - document.documentElement.clientHeight);

    expect(overflow, "pixels the page can scroll").toBe(0);
  });
});

// WCAG 2.5.8: a target is at least 24 CSS pixels each way.
test("every button in the panel is at least 24px tall", async ({ page }) => {
  await openWith(page, publicWithoutLogin);

  const heights = await page.locator("#hosts button, #findings button").evaluateAll((buttons) =>
    buttons.map((button) => Math.round(button.getBoundingClientRect().height)),
  );

  expect(heights.length).toBeGreaterThan(1);
  expect(heights.filter((height) => height < 24)).toEqual([]);
});

test("a finding of a kind found once is named by its title and its node", async ({ page }) => {
  await openWith(page, withWarning);

  await expect(page.locator("#findings .finding").getByRole("button", { name: /Tried before a login.*app/ })).toHaveCount(1);
});

// Secondary text: the notes and numbers the panel sets in the muted ink.
const withSecondaryText = {
  ...publicWithoutLogin,
  nodes: publicWithoutLogin.nodes.map((node) => (node.kind === "router" ? { ...node, rule: "Host(`app.example`)", priority: "1000", tls: true } : node)),
  findings: [{ level: "note", node: "router:app", title: "Public router without login", detail: "public entrypoints: web" }],
};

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
  const opacityOf = (node: Locator): Promise<number> => node.evaluate((element) => Number(getComputedStyle(element).opacity));

  expect(await opacityOf(row(page, "other"))).toBeGreaterThanOrEqual(0.45);

  await page.getByRole("button", { name: "At-risk hosts only" }).click();
  await drawing(page).click({ position: { x: 5, y: 5 } });

  expect(await opacityOf(row(page, "other"))).toBeGreaterThanOrEqual(0.45);
});

// The graph fills the window; a window that changes size gets it fitted again, unless the user moved the view.
test("resizing the window fits an untouched graph again", async ({ page }) => {
  await openWith(page, chain);
  const before = await nodesOf(page, "router").boundingBox();

  await page.setViewportSize({ width: 700, height: 500 });

  await expect.poll(async () => (await nodesOf(page, "router").boundingBox())?.width).not.toBe(before?.width);
});

test("resizing the window leaves a view the user zoomed alone", async ({ page }) => {
  await openWith(page, chain);
  await drawing(page).hover({ position: { x: 5, y: 5 } });
  await page.mouse.wheel(0, 300);
  const zoomed = await page.locator("#viewport").getAttribute("transform");

  await page.setViewportSize({ width: 700, height: 500 });
  await page.waitForTimeout(300);

  expect(await page.locator("#viewport").getAttribute("transform")).toBe(zoomed);
});

test("a pill's text fits inside the pill", async ({ page }) => {
  await openWith(page, publicWithoutLogin);

  const overflows = await page.locator("#nodes .pill-text").evaluateAll((texts) =>
    texts.flatMap((text) => {
      const pill = text.previousElementSibling?.getBoundingClientRect();
      return pill !== undefined && text.getBoundingClientRect().width > pill.width ? [text.textContent] : [];
    }),
  );

  expect(overflows).toEqual([]);
});

test("the Trace button of a way in to any host is named so", async ({ page }) => {
  await openWith(page, publicWithoutLogin);

  await expect(page.locator("#hosts .via").getByRole("button", { name: "Trace any host on web" })).toHaveCount(1);
});

// SVG focus doesn't scroll anything: the view itself brings a focused box in.
const rightEdgeOf = async (locator: Locator): Promise<number> => {
  const box = await locator.boundingBox();
  return box === null ? 0 : box.x + box.width;
};

test("tabbing to a box beyond the edge pans it into view", async ({ page }) => {
  await openWith(page, chain);
  await drawing(page).hover({ position: { x: 5, y: 5 } });
  await page.mouse.wheel(0, -1500);
  const service = nodesOf(page, "service");
  const edge = await rightEdgeOf(drawing(page));
  expect(await rightEdgeOf(service), "starts off screen").toBeGreaterThan(edge);

  await service.focus();

  expect(await rightEdgeOf(service)).toBeLessThanOrEqual(edge);
});

test("the placeholder service has a help bubble that opens its explanation", async ({ page }) => {
  await openLoaded(page);
  const help = page.getByRole("dialog", { name: "About the placeholder service" });
  await expect(help).toBeHidden();

  await page.getByRole("button", { name: "About noop@internal" }).click();

  await expect(help).toContainText("the redirect answers before any request reaches it");
  await expect(help.getByRole("link")).toHaveAttribute("rel", "noopener noreferrer");
  await expect(help).toBeInViewport({ ratio: 1 });

  await page.keyboard.press("Escape");

  await expect(help).toBeHidden();
});

test("the help bubble works from the keyboard, and zooming closes its explanation", async ({ page }) => {
  await openLoaded(page);
  const help = page.getByRole("dialog", { name: "About the placeholder service" });

  await page.getByRole("button", { name: "About noop@internal" }).press("Enter");
  await expect(help).toBeVisible();
  await page.keyboard.press("+");

  await expect(help).toBeHidden();
});

test("resizing the window closes the placeholder's explanation, whose bubble moves", async ({ page }) => {
  await openLoaded(page);
  const help = page.getByRole("dialog", { name: "About the placeholder service" });
  await page.getByRole("button", { name: "About noop@internal" }).click();
  await page.keyboard.press("+"); // a view of the user's own, which a resize leaves as it is
  await page.getByRole("button", { name: "About noop@internal" }).press("Enter");
  await expect(help).toBeVisible();

  await page.setViewportSize({ width: 1100, height: 700 });

  await expect(help).toBeHidden();
});

test("focusing a help bubble outside the view pans it into view", async ({ page }) => {
  await openLoaded(page);
  const bubble = page.getByRole("button", { name: "About noop@internal" });
  await Array.from({ length: 8 }).reduce<Promise<void>>((zoomed) => zoomed.then(() => page.keyboard.press("+")), Promise.resolve());
  await expect(bubble).not.toBeInViewport();

  await bubble.focus();

  await expect(bubble).toBeInViewport();
});

test("the explanation closes with its Close button", async ({ page }) => {
  await openLoaded(page);
  const help = page.getByRole("dialog", { name: "About the placeholder service" });
  await page.getByRole("button", { name: "About noop@internal" }).click();

  await help.getByRole("button", { name: "Close" }).click();

  await expect(help).toBeHidden();
});

// The fixture's Traefik has no Docker provider: an unused service of one is added to its answer.
test("an unused Docker service has a help bubble that says where it comes from", async ({ page }) => {
  const name = "traefik-traefik@docker";
  await page.route("**/api/graph", async (route) => {
    const response = await route.fetch();
    const graph = (await response.json()) as GraphJSON;
    const id = `service:${name}`;
    await route.fulfill({
      response,
      json: {
        ...graph,
        nodes: [...graph.nodes, { id, kind: "service", name }],
        findings: [...(graph.findings ?? []), { check: "unused-service", level: "note", node: id, title: "Service used by no router", detail: "Traefik's Docker provider creates a default service." }],
      },
    });
  });
  await openLoaded(page);
  const help = page.getByRole("dialog", { name: "About this unused service" });

  await page.getByRole("button", { name: `About ${name}` }).click();

  await expect(help).toContainText("Traefik's Docker provider creates a default service.");
  await expect(help.getByRole("link")).toHaveAttribute("href", /providers\/docker\/#service-definition$/);
  await expect(help.getByRole("link")).toHaveCount(1);
});

test("resizing with the explanation open still fits the whole graph", async ({ page }) => {
  await openLoaded(page);
  await page.getByRole("button", { name: "About noop@internal" }).click();
  await expect(page.getByRole("dialog", { name: "About the placeholder service" })).toBeVisible();

  await page.setViewportSize({ width: 500, height: 900 }); // the services end up beyond the old view
  await expect(page.getByRole("dialog", { name: "About the placeholder service" })).toBeHidden();

  const resized = (await page.locator("#viewport").getAttribute("transform")) ?? "";
  await page.keyboard.press("0");
  await expect(page.locator("#viewport")).toHaveAttribute("transform", resized);
});

test("a click on a help bubble at the edge of the view opens it, without moving the graph", async ({ page }) => {
  await openLoaded(page);
  const bubble = page.getByRole("button", { name: "About noop@internal" });
  const at = (await bubble.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };
  const area = (await drawing(page).boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };
  const distance = area.x + area.width - 12 - (at.x + at.width / 2);
  await page.mouse.move(area.x + 5, area.y + 5);
  await page.mouse.down();
  await page.mouse.move(area.x + 5 + distance, area.y + 5, { steps: 5 });
  await page.mouse.up();
  const panned = await bubble.boundingBox();

  await bubble.click();

  await expect(page.getByRole("dialog", { name: "About the placeholder service" })).toBeVisible();
  expect(await bubble.boundingBox()).toEqual(panned);
});

test("a keyboard-focused help bubble is not faded with its box", async ({ page }) => {
  await openLoaded(page);
  await nodesOf(page, "router").first().click();
  const bubble = page.getByRole("button", { name: "About noop@internal" });
  await expect(bubble).toHaveCSS("opacity", "0.45"); // its box is not part of the selection

  await page.getByRole("button", { name: "noop@internal, placeholder" }).focus();
  await page.keyboard.press("Tab");

  await expect(bubble).toBeFocused();
  await expect(bubble).toHaveCSS("opacity", "1");
});
