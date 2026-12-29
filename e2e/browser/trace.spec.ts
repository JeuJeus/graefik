import type { GraphJSON, NodeJSON } from "../../internal/web/ui/src/model/graph.ts";
import type { Page } from "@playwright/test";
import { expect, test } from "./coverage.ts";
import { expectSelected, hostCard, nodesOf, openLoaded, openWith, refreshGraph, row, traceOn } from "./app.ts";
import { boxOf } from "./measure.ts";
import { chain, publicWithoutLogin, traced, twoHosts } from "./graphs.ts";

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

const openTraced = async (page: Page): Promise<void> => {
  await openWith(page, chain);
  await page.route("**/api/trace?**", (route) => route.fulfill({ json: traced }));
  await traceOn(page, "web · Unknown reach", "http://app.example/");
};

test("an entrypoint's middleware carries its ep badge inside a chip of one line", async ({ page }) => {
  await openTraced(page);

  const result = page.locator("#trace-result");
  const [marked, plain] = [await boxOf(result.locator(".chip.ep")), await boxOf(result.locator(".chip:not(.ep)").first())];
  expect(marked.height, "as high as a chip without a badge").toBeCloseTo(plain.height, 0);
  const badge = await boxOf(result.locator(".chip.ep small"));
  expect(Math.abs(badge.y + badge.height / 2 - (marked.y + marked.height / 2)), "badge beside the name").toBeLessThan(2);
});

test("a trace step's notes stay on their own line", async ({ page }) => {
  await openTraced(page);

  const step = page.locator("#trace-result .step").last();
  const [name, note] = [await boxOf(step.locator(":scope > span").first()), await boxOf(step.locator(":scope > small"))];
  expect(note.y).toBeGreaterThanOrEqual(name.y + name.height);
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

// app on web and websecure, over TLS on websecure; other on web only.
const suggesting = {
  nodes: [
    ...twoHosts.nodes,
    { id: "entrypoint:websecure", kind: "entrypoint", name: "websecure", zone: "public" },
    { id: "router:secure", kind: "router", name: "secure", status: "enabled", tls: true, hosts: ["app.example"], paths: ["/api"], ways: [{ entryPoint: "entrypoint:websecure", guard: "none" }] },
  ],
  edges: [...twoHosts.edges, { from: "entrypoint:websecure", to: "router:secure" }],
} satisfies GraphJSON;

const suggestions = (page: Page): Promise<readonly string[]> =>
  page.getByLabel("URL").evaluate((input) => [...((input as HTMLInputElement).list?.options ?? [])].map((option) => option.value));

test("the URL field suggests the URLs the routing knows on the chosen entrypoint", async ({ page }) => {
  await openWith(page, suggesting);
  await page.getByRole("tab", { name: "Trace" }).click();
  await page.getByLabel("Entrypoint").selectOption({ label: "web · Internet" });
  expect(await suggestions(page)).toEqual(["http://app.example/", "http://other.example/"]);

  await page.getByLabel("Entrypoint").selectOption({ label: "websecure · Internet" });

  await expect.poll(() => suggestions(page)).toEqual(["https://app.example/api"]);
});

test("a host card's Trace button that changes the entrypoint changes the suggestions too", async ({ page }) => {
  await openWith(page, suggesting);
  await page.route("**/api/trace?**", (route) => route.fulfill({ json: traced }));

  await hostCard(page, "app.example").locator(".via", { hasText: "websecure" }).getByRole("button", { name: "Trace" }).click();

  await expect(page.getByLabel("Entrypoint")).toHaveValue(/websecure/);
  expect(await suggestions(page)).toEqual(["https://app.example/api"]);
});

// The field takes a chosen suggestion as its value; the browser's own list
// can't be driven here, so the test puts each value in as choosing it would.
// e2e/dynamic.yaml: delorean and clocktower, the latter also with /health, on open.
test("each URL suggested by the real Traefik's routing traces to a router", async ({ page }) => {
  await openLoaded(page);
  await page.getByRole("tab", { name: "Trace" }).click();
  const open = await page.getByLabel("Entrypoint").locator("option", { hasText: /^open / }).textContent();
  await page.getByLabel("Entrypoint").selectOption({ label: open ?? "" });
  const urls = await suggestions(page);
  expect(urls).toContain("http://clocktower.localhost/health");

  await urls.reduce((traced: Promise<void>, url) => traced.then(() => expectVerdict(page, open ?? "", url)), Promise.resolve());
});

const expectVerdict = async (page: Page, entryPoint: string, url: string): Promise<void> => {
  await traceOn(page, entryPoint, url);
  await expect(page.getByRole("button", { name: "Trace", exact: true }), "the trace has finished, not only the one before").toBeEnabled();
  // A router tried earlier may take it, but some router does: the rule names it exactly.
  await expect(page.locator("#trace-result .verdict").first(), url).not.toHaveText(/^$|^No router matches/);
  await expect(page.locator("#trace-status"), url).not.toHaveText(/^Not traced/);
};

// A host card's way in traces its host: run at once when the URL is exact.
const publicApp = {
  ...publicWithoutLogin,
  nodes: [
    ...publicWithoutLogin.nodes.map((node): NodeJSON => (node.kind === "router" ? { ...node, hosts: ["app.example"] } : node)),
    { id: "service:other", kind: "service", name: "other" },
  ],
} satisfies GraphJSON;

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
