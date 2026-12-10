import { expect, type Locator, type Page, type Route, test } from "@playwright/test";

import type { GraphJSON } from "../../internal/web/ui/src/graph.ts";

const openLoaded = async (page: Page): Promise<void> => {
  await page.goto("/");
  await expect(page.locator("#status")).toHaveText(/^Loaded/);
};

const refreshGraph = async (page: Page): Promise<void> => {
  await page.locator("#refresh").click();
  await expect(page.locator("#status")).toHaveText(/^Loaded/);
};

test("loads and draws the routing graph", async ({ page }) => {
  await page.goto("/");

  await expect(page.locator("#status")).toHaveText(/^Loaded \d+ nodes, \d+ edges$/);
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

  await expect(page.locator("#status")).toHaveText(/^Loaded/);
  await expect(page.locator("#refresh")).toBeEnabled();
});

// Feedback while fetching. The click sets it synchronously, so a refresh test
// waiting for "Loaded" waits for the new load, not the old text.
test("shows Loading… while the graph is fetched", async ({ page }) => {
  await page.route("**/api/graph", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await route.continue();
  });

  await page.goto("/");

  await expect(page.locator("#status")).toHaveText("Loading…");
  await expect(page.locator("#status")).toHaveText(/^Loaded/);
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

// The router's middleware "<b>bold</b>" must arrive as literal text.
const chainWithMiddlewares = {
  ...chain,
  nodes: chain.nodes.map((node) =>
    node.kind === "router" ? { ...node, middlewares: ["strip@file", "<b>bold</b>@file"] } : node,
  ),
};

// Details visible, ready for a test of what hides them.
const openWithRouterSelected = async (page: Page): Promise<void> => {
  await openWith(page, chain);
  await nodesOf(page, "router").click();
  await expect(page.locator("#details")).toBeVisible();
};

test("clicking a router shows its details, Traefik's names as text", async ({ page }) => {
  await openWith(page, chainWithMiddlewares);

  await nodesOf(page, "router").click();

  const details = page.locator("#details");
  await expect(details).toBeVisible();
  await expect(details).toContainText("app");
  await expect(details).toContainText("enabled");
  await expect(details).toContainText("strip@file");
  await expect(details).toContainText("<b>bold</b>@file");
  await expect(details.locator("b")).toHaveCount(0);
});

// Nodes are buttons: reachable with Tab, and Enter shows their details too.
test("a router is selected with the keyboard as well", async ({ page }) => {
  await openWith(page, chain);

  await nodesOf(page, "router").focus();
  await page.keyboard.press("Enter");

  await expect(page.locator("#details")).toContainText("enabled");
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

test("clicking the background hides the details", async ({ page }) => {
  await openWithRouterSelected(page);

  await drawing(page).click({ position: { x: 5, y: 5 } });

  await expect(page.locator("#details")).toBeHidden();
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

// A router serving the Internet without a login is the main risk: its row says
// so in its border and with a gap chip.
const publicWithoutLogin = {
  ...chain,
  nodes: chain.nodes.map((node) => {
    if (node.kind === "entrypoint") return { ...node, zone: "public" };
    return node.kind === "router" ? { ...node, ways: [{ entryPoint: "web", guard: "none" }] } : node;
  }),
};

test("a router serving the Internet without a login is drawn as a danger", async ({ page }) => {
  await openWith(page, publicWithoutLogin);

  const router = nodesOf(page, "router");
  await expect(router).toHaveClass(/\brisk-danger\b/);
  await expect(router).toContainText("no login");
});

// Findings come with Traefik's reasons; the "<b>bold</b>" middleware name
// (e2e/dynamic.yaml) must arrive as literal text.
test("the Exposure tab lists findings, Traefik's errors as text", async ({ page }) => {
  await openLoaded(page);

  const findings = page.locator("#findings");
  await expect(findings).toContainText("broken@file");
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
  await expect(route).toContainText("1000");
  await expect(route).toContainText("Host(`<b>app</b>.example`)");
  await expect(route).toContainText("TLS");
  await expect(route.locator("b")).toHaveCount(0);
});

// Trace: where a URL arriving on an entrypoint goes, as /api/trace says.
const traced = {
  hops: [
    {
      entryPoint: "web",
      outcome: "routed",
      entryPointMiddlewares: ["<i>headers</i>@file"],
      routers: [{ name: "<b>app</b>", middlewares: ["strip@file"] }],
      service: "app",
      servers: ["http://10.0.0.2:80"],
      candidates: ["by-header@file"],
    },
  ],
};

const traceOn = async (page: Page, entryPoint: string, url: string): Promise<void> => {
  await page.getByRole("tab", { name: "Trace" }).click();
  await page.getByLabel("Entrypoint").selectOption({ label: entryPoint });
  await page.getByLabel("URL").fill(url);
  await page.getByRole("button", { name: "Trace", exact: true }).click();
};

test("the Trace tab offers the graph's entrypoints", async ({ page }) => {
  await openWith(page, { ...chain, nodes: [...chain.nodes, { id: "entrypoint:lan", kind: "entrypoint", name: "lan" }] });

  await page.getByRole("tab", { name: "Trace" }).click();

  await expect(page.getByLabel("Entrypoint").locator("option")).toHaveText([/web/, /lan/]);
});

test("the Trace tab asks Go where the URL goes on the chosen entrypoint", async ({ page }) => {
  await openWith(page, chain);
  const asked = page.waitForRequest("**/api/trace?**");
  await page.route("**/api/trace?**", (route) => route.fulfill({ json: traced }));

  await traceOn(page, "web (Unknown reach)", "http://app.example/a b");

  const query = new URL((await asked).url()).searchParams;
  expect([query.get("entrypoint"), query.get("url")]).toEqual(["web", "http://app.example/a b"]);
});

test("the Trace tab shows the verdict and the path taken, Traefik's names as text", async ({ page }) => {
  await openWith(page, chain);
  await page.route("**/api/trace?**", (route) => route.fulfill({ json: traced }));

  await traceOn(page, "web (Unknown reach)", "http://app.example/");

  const hop = page.locator("#trace-result .hop");
  await expect(hop.locator(".verdict")).toHaveText("Reaches app");
  await expect(hop.locator(".step")).toHaveText([/web/, /<b>app<\/b>/, /app.*http:\/\/10\.0\.0\.2:80/]);
  await expect(hop.locator(".chip.ep")).toContainText("<i>headers</i>");
  await expect(hop).toContainText("by-header@file is tried first");
  await expect(hop.locator("b, i")).toHaveCount(0);
});

test("a URL Go rejects shows why, not the trace of before", async ({ page }) => {
  await openWith(page, chain);
  await page.route("**/api/trace?**", (route) => route.fulfill({ json: traced }));
  await traceOn(page, "web (Unknown reach)", "http://app.example/");
  await page.unroute("**/api/trace?**");
  await page.route("**/api/trace?**", (route) => route.fulfill({ status: 400, body: "invalid URL" }));

  await traceOn(page, "web (Unknown reach)", "http://app.example/");

  await expect(page.locator("#trace-status")).toHaveText("Not traced: the URL or the entrypoint is not valid");
  await expect(page.locator("#trace-result .hop")).toHaveCount(0);
});

// e2e/dynamic.yaml: api on websecure passes /api/v1 on to its child api-v1.
test("a trace against the real Traefik follows a parent router to its child", async ({ page }) => {
  await openLoaded(page);
  await page.getByRole("tab", { name: "Trace" }).click();
  const websecure = await page.getByLabel("Entrypoint").locator("option", { hasText: "websecure" }).textContent();

  await traceOn(page, websecure ?? "", "http://any.localhost/api/v1/users");

  const hop = page.locator("#trace-result .hop");
  await expect(hop.locator(".verdict")).toHaveText("Reaches whoami@file");
  await expect(hop.locator(".step")).toHaveText([/websecure/, /^api@file/, /^api-v1@file/, /^whoami@file/]);
});

// A host card's way in traces its host: run at once when the URL is exact.
const publicApp = {
  ...publicWithoutLogin,
  nodes: publicWithoutLogin.nodes.map((node) => (node.kind === "router" ? { ...node, hosts: ["app.example"] } : node)),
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
  const other = { hops: [{ entryPoint: "web", outcome: "routed", service: "other" }] };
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
  await traceOn(page, "web (Internet)", "http://slow.example/");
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
  await traceOn(page, "web (Internet)", "http://slow.example/");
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

// Mock-up D: the graph keeps about two thirds, the panel the rest, beside it.
test("on a wide screen the graph takes about two thirds, the panel the rest on its right", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 900 });
  await openWith(page, chain);

  const [graph, panel] = [page.locator("#graph"), page.locator("#panel")];
  const share = (await widthOf(graph)) / 1500;
  expect(share, "graph share of the width").toBeGreaterThan(0.6);
  expect(share, "graph share of the width").toBeLessThan(0.7);
  expect((await panel.boundingBox())?.x ?? 0, "panel right of the graph").toBeGreaterThanOrEqual(await widthOf(graph));
});

const boxOf = async (locator: Locator): Promise<{ x: number; y: number; width: number; height: number }> => {
  const box = await locator.boundingBox();
  expect(box, "not drawn").not.toBeNull();
  return box ?? { x: 0, y: 0, width: 0, height: 0 };
};

// The boxes look alike at a glance: a key above the graph tells them apart.
test("a legend above the graph names the kinds of boxes", async ({ page }) => {
  await openWith(page, chain);

  const legend = page.locator("#legend");
  await expect(legend).toContainText("Entrypoint");
  await expect(legend).toContainText("Router with its middleware gates");
  await expect(legend).toContainText("Service");
  expect((await boxOf(legend)).y, "above the drawing").toBeLessThan((await boxOf(drawing(page))).y);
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

  await handle.click();

  await expect(handle).toHaveAttribute("aria-expanded", "true");
  await expect.poll(async () => (await panel.boundingBox())?.height).toBeGreaterThan(600);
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

    await page.goto("/");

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

// The selected node may be gone after a reload: its details must not stay.
test("a refresh hides the details", async ({ page }) => {
  await openWithRouterSelected(page);

  await page.route("**/api/graph", answer502);
  await page.locator("#refresh").click();

  await expect(page.locator("#status")).toHaveText("Routing data unavailable");
  await expect(page.locator("#details")).toBeHidden();
});
