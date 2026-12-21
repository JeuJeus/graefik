import type { GraphJSON } from "../../internal/web/ui/src/model/graph.ts";
import { expect, test } from "./coverage.ts";
import { drawing, nodesOf, openLoaded } from "./app.ts";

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
