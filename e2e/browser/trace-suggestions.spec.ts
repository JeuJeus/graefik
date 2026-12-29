import type { GraphJSON, NodeJSON } from "../../internal/web/ui/src/model/graph.ts";
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./coverage.ts";
import { hostCard, openLoaded, openWith, traceOn } from "./app.ts";
import { chain, traced, twoHosts } from "./graphs.ts";

// app on web and websecure, over TLS on websecure; other on web only.
const suggesting = {
  nodes: [
    ...twoHosts.nodes,
    { id: "entrypoint:websecure", kind: "entrypoint", name: "websecure", zone: "public" },
    { id: "router:secure", kind: "router", name: "secure", status: "enabled", tls: true, hosts: ["app.example"], paths: ["/api"], ways: [{ entryPoint: "entrypoint:websecure", guard: "none" }] },
  ],
  edges: [...twoHosts.edges, { from: "entrypoint:websecure", to: "router:secure" }],
} satisfies GraphJSON;

const field = (page: Page): Locator => page.getByRole("combobox", { name: "URL" });
const list = (page: Page): Locator => page.getByRole("listbox", { name: /^Known URLs/ });
const options = (page: Page): Locator => list(page).getByRole("option");

// The suggestions a click into the URL field opens.
const suggestions = async (page: Page): Promise<readonly string[]> => {
  await field(page).click();
  await expect(list(page)).toBeVisible();
  return options(page).allTextContents();
};

const openTrace = async (page: Page, graph: GraphJSON, entryPoint: string): Promise<void> => {
  await openWith(page, graph);
  await page.getByRole("tab", { name: "Trace" }).click();
  await page.getByLabel("Entrypoint").selectOption({ label: entryPoint });
};

test("the URL field suggests the URLs the routing knows on the chosen entrypoint", async ({ page }) => {
  await openTrace(page, suggesting, "web · Internet");
  expect(await suggestions(page)).toEqual(["http://app.example/", "http://other.example/"]);

  await page.getByLabel("Entrypoint").selectOption({ label: "websecure · Internet" });

  expect(await suggestions(page)).toEqual(["https://app.example/api"]);
});

test("a host card's Trace button that changes the entrypoint changes the suggestions too", async ({ page }) => {
  await openWith(page, suggesting);
  await page.route("**/api/trace?**", (route) => route.fulfill({ json: traced }));

  await hostCard(page, "app.example").locator(".via", { hasText: "websecure" }).getByRole("button", { name: "Trace" }).click();
  await field(page).fill("");

  expect(await suggestions(page)).toEqual(["https://app.example/api"]);
});

test("the list says the URLs come from the routing and may not match as shown", async ({ page }) => {
  await openTrace(page, suggesting, "web · Internet");

  await field(page).click();

  await expect(list(page)).toHaveAccessibleName("Known URLs (2)");
  await expect(page.locator(".suggestions")).toContainText("may match another router, or none");
  await expect(field(page)).toHaveAccessibleDescription(/may match another router, or none/);
});

test("typing narrows the suggestions and shows the matching part in bold", async ({ page }) => {
  await openTrace(page, suggesting, "web · Internet");

  await field(page).fill("OTHER");

  await expect(options(page)).toHaveText(["http://other.example/"]);
  await expect(options(page).locator("strong")).toHaveText("other");
  await expect(list(page)).toHaveAccessibleName("Known URLs (1)");
});

test("the browser's own form history stays out of the URL field", async ({ page }) => {
  await openTrace(page, suggesting, "web · Internet");

  await expect(field(page)).toHaveAttribute("autocomplete", "off");
});

test("Down and Up move through the suggestions, Enter fills the URL in without tracing it", async ({ page }) => {
  await openTrace(page, suggesting, "web · Internet");
  await field(page).focus();
  await expect(field(page)).toHaveAttribute("aria-expanded", "false");

  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");

  await expect(field(page)).toHaveAttribute("aria-expanded", "true");
  await expect(options(page).nth(1)).toHaveAttribute("aria-selected", "true");
  await expect(field(page)).toHaveAttribute("aria-activedescendant", (await options(page).nth(1).getAttribute("id")) ?? "");
  await page.keyboard.press("Enter");
  await expect(field(page)).toHaveValue("http://other.example/");
  await expect(list(page)).toBeHidden();
  await expect(page.locator("#trace-status")).toHaveText("");
});

test("clicking a suggestion fills it in and leaves the focus in the field", async ({ page }) => {
  await openTrace(page, suggesting, "web · Internet");
  await field(page).click();

  await options(page).filter({ hasText: "other" }).click();

  await expect(field(page)).toHaveValue("http://other.example/");
  await expect(field(page)).toBeFocused();
  await expect(list(page)).toBeHidden();
});

test("Escape closes the list and keeps the field; a second Escape leaves it as before", async ({ page }) => {
  await openTrace(page, suggesting, "web · Internet");
  await field(page).click();

  await page.keyboard.press("Escape");

  await expect(list(page)).toBeHidden();
  await expect(field(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await page.keyboard.press("1");
  await expect(page.getByRole("tab", { name: "Exposure" })).toHaveAttribute("aria-selected", "true");
});

test("the list closes when the field loses the focus, and when the trace runs", async ({ page }) => {
  await openTrace(page, suggesting, "web · Internet");
  await page.route("**/api/trace?**", (route) => route.fulfill({ json: traced }));
  await field(page).click();
  await expect(list(page)).toBeVisible();
  await page.getByLabel("Entrypoint").focus();
  await expect(list(page)).toBeHidden();

  await field(page).fill("http://app");
  await expect(list(page)).toBeVisible();
  await page.keyboard.press("Enter");

  await expect(page.locator("#trace-result .verdict")).toHaveText("Reaches app");
  await expect(list(page)).toBeHidden();
});

test("Enter with no suggestion active closes the list, also when the browser rejects the URL", async ({ page }) => {
  await openTrace(page, suggesting, "web · Internet");

  await field(page).fill("app");
  await expect(list(page)).toBeVisible();
  await page.keyboard.press("Enter");

  await expect(list(page)).toBeHidden();
});

test("a click into the field while the list is open keeps the active suggestion", async ({ page }) => {
  await openTrace(page, suggesting, "web · Internet");
  await field(page).click();
  await page.keyboard.press("ArrowDown");

  await field(page).click();

  await expect(options(page).first()).toHaveAttribute("aria-selected", "true");
});

test("/ on the Trace tab focuses the URL field without opening the list", async ({ page }) => {
  await openTrace(page, suggesting, "web · Internet");
  await page.getByRole("tab", { name: "Trace" }).focus();

  await page.keyboard.press("/");

  await expect(field(page)).toBeFocused();
  await expect(list(page)).toBeHidden();
});

test("without suggestions the list stays closed", async ({ page }) => {
  await openTrace(page, chain, "web · Unknown reach");

  await field(page).fill("http://");

  await expect(list(page)).toBeHidden();
  await expect(field(page)).toHaveAttribute("aria-expanded", "false");
});

// A host named like markup is a suggestion like any other: text only.
const hostile = {
  ...twoHosts,
  nodes: twoHosts.nodes.map((node): NodeJSON => (node.id === "router:other" ? { ...node, hosts: ["<img src=x onerror=alert(1)>"] } : node)),
} satisfies GraphJSON;

test("a suggestion from a hostile host is text, with no markup", async ({ page }) => {
  await openTrace(page, hostile, "web · Internet");

  await field(page).fill("img");

  await expect(options(page)).toHaveText(["http://<img src=x onerror=alert(1)>/"]);
  await expect(list(page).locator("img")).toHaveCount(0);
});

// The test fills each suggestion in, as choosing it does. e2e/dynamic.yaml:
// delorean and clocktower, the latter also with /health, on open.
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
