import type { Locator } from "@playwright/test";
import { expect, test } from "./coverage.ts";
import { expectSelected, openWith } from "./app.ts";
import { openSheet } from "./open.ts";
import { chain, manyHosts, twoHosts } from "./graphs.ts";
import { linesOf, paletteColourOf } from "./measure.ts";

const styleOf = (element: Locator): Promise<{ fontStyle: string; color: string }> =>
  element.evaluate((node) => ({ fontStyle: getComputedStyle(node).fontStyle, color: getComputedStyle(node).color }));

test("a Lanes route selects its row in the graph", async ({ page }) => {
  await openWith(page, twoHosts);
  await page.getByRole("tab", { name: "Lanes" }).click();

  await page.locator("#pane-lanes .route").filter({ hasText: "other" }).getByRole("button").click();

  await expectSelected(page, "other", "app");
  await expect(page.getByRole("tab", { name: "Lanes" })).toHaveAttribute("aria-selected", "true");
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

// Not by colour alone: the default stands in italics, the words are read.
test("a priority the server marks as its rule's length is muted italics and read as such; a set one stands upright", async ({ page }) => {
  await openWith(page, {
    ...twoHosts,
    nodes: twoHosts.nodes.map((node) => {
      const rule = `Host(\`${node.name}.test\`)`;
      return node.kind !== "router" ? node : { ...node, rule, priority: String(rule.length), priorityIsRuleLength: node.name === "app" };
    }),
  });

  await page.getByRole("tab", { name: "Lanes" }).click();

  const routes = page.locator("#pane-lanes .route");
  const ruleLength = routes.filter({ hasText: "app" }).locator(".priority");
  const set = routes.filter({ hasText: "other" }).locator(".priority");
  await expect(ruleLength).toHaveText("Priority 16, rule length");
  await expect(ruleLength.locator(".sr-only").last()).toHaveText(", rule length");
  await expect(set).toHaveText("Priority 18");
  expect(await styleOf(ruleLength), "rule length").toEqual({ fontStyle: "italic", color: await paletteColourOf(page, "--muted") });
  expect(await styleOf(set), "set").toEqual({ fontStyle: "normal", color: await paletteColourOf(page, "--ink") });
});

test("each lane labels its priority column once, seen but not read", async ({ page }) => {
  await openWith(page, twoHosts);

  await page.getByRole("tab", { name: "Lanes" }).click();

  const label = page.locator("#pane-lanes .lane .priority-heading");
  await expect(label).toHaveCount(await page.locator("#pane-lanes .lane:has(.route)").count());
  await expect(label.first()).toHaveText("Priority");
  await expect(label.first()).toHaveAttribute("aria-hidden", "true");
});

// Just below MaxInt64, where Traefik's own routers sit.
test("a very large priority is shown as an expression and read as the number, and the tab says what it is", async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 800 });
  await openWith(page, {
    nodes: chainWithRule.nodes.map((node) => (node.kind === "router" ? { ...node, priority: "9223372036854775806" } : node)),
    edges: chain.edges,
  });
  await openSheet(page);

  await page.getByRole("tab", { name: "Lanes" }).click();

  await expect(page.locator("#pane-lanes .priority-note")).toHaveText(
    "Traefik tries routers top to bottom, and the first match wins. The number is the router's priority; in italics, it is the rule's length, Traefik's default.",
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

test("in a lane of only disabled routers the priority label sits under the Disabled heading, over the numbers", async ({ page }) => {
  await openWith(page, {
    nodes: [{ id: "entrypoint:web", kind: "entrypoint", name: "web" }, { id: "router:off", kind: "router", name: "off", status: "disabled" }],
    edges: [{ from: "entrypoint:web", to: "router:off" }],
  });

  await page.getByRole("tab", { name: "Lanes" }).click();

  await expect(page.locator("#pane-lanes .lane").locator(".disabled-heading, .priority-heading, .route")).toHaveText(["Disabled", "Priority", /off/]);
});

// The panel's lists scroll, the page never does: text only read aloud, placed
// absolutely, must not stretch the page past the window.
[{ width: 390, height: 740 }, { width: 1280, height: 720 }].forEach((viewport) => {
  test(`at ${String(viewport.width)}px a long Lanes list doesn't make the page scroll`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openWith(page, manyHosts);
    await openSheet(page);
    await page.getByRole("tab", { name: "Lanes" }).click();

    const overflow = await page.evaluate(() => document.documentElement.scrollHeight - document.documentElement.clientHeight);

    expect(overflow, "pixels the page can scroll").toBe(0);
  });
});
