import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./coverage.ts";
import { openWith } from "./app.ts";
import { chain } from "./graphs.ts";
import { type Box, boxOf } from "./measure.ts";
import { touchScreen } from "./touch.ts";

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

const phone = { width: 400, height: 800 };

const onPhone = async (page: Page): Promise<void> => {
  await page.setViewportSize(phone);
  await openWith(page, chain);
};

const handleOf = (page: Page): Locator => page.getByRole("button", { name: "Details" });

// The sheet starts hidden; one tap opens it to its default height.
const onPhoneWithSheetOpen = async (page: Page): Promise<void> => {
  await onPhone(page);
  await handleOf(page).click();
};

const panelOf = (page: Page): Locator => page.locator("#panel");

const sheetHeightOf = async (page: Page): Promise<number> => (await boxOf(panelOf(page))).height;

const expectDefaultHeight = async (page: Page): Promise<void> => {
  expect(await sheetHeightOf(page), "42 % of the height").toBeCloseTo(0.42 * phone.height, -1);
};

const centreOf = (box: Box): readonly [number, number] => [box.x + box.width / 2, box.y + box.height / 2];

// Presses the sheet's handle and moves it by `distance` pixels, down if positive, up if negative.
const pressAndMoveHandle = async (page: Page, distance: number): Promise<void> => {
  const [x, y] = centreOf(await boxOf(handleOf(page)));
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + distance, { steps: 10 });
};

const dragHandle = async (page: Page, distance: number): Promise<void> => {
  await pressAndMoveHandle(page, distance);
  await page.mouse.up();
};

const middleY = (box: Box): number => box.y + box.height / 2;

// On a phone the graph comes first: the sheet starts as its handle, the graph fitted to the whole screen above it.
test("on a phone the sheet starts hidden and the graph is fitted to the room above its handle", async ({ page }) => {
  await onPhone(page);

  await expect(page.getByRole("tablist")).toBeHidden();
  await expect(handleOf(page)).toHaveAttribute("aria-expanded", "false");
  const [sheet, graph, drawn] = [await boxOf(panelOf(page)), await boxOf(page.locator("#graph")), await boxOf(page.locator("#viewport"))];
  expect(graph.y + graph.height, "the graph reaches the handle").toBeCloseTo(sheet.y, 0);
  // Within 50px: band labels and curved edges reach past the bounds the fit centres; fitted to the
  // room left by an open sheet, the drawing would sit over 100px higher.
  expect(middleY(drawn), "the drawing centred in the whole graph area").toBeCloseTo(middleY(graph), -2);
});

// On a phone the panel is a bottom sheet under the graph; its handle pulls it up.
test("on a narrow screen the panel is a bottom sheet its handle expands", async ({ page }) => {
  await onPhoneWithSheetOpen(page);
  const handle = handleOf(page);

  const sheet = await boxOf(panelOf(page));
  expect(sheet.width, "full width").toBe(phone.width);
  await expectDefaultHeight(page);
  expect(sheet.y + sheet.height, "at the bottom").toBeCloseTo(phone.height, 0);
  await expect(handle).toHaveAttribute("aria-expanded", "true");
  expect((await boxOf(handle)).height, "a target of at least 28px").toBeGreaterThanOrEqual(28);

  await handle.click();

  await expect(handle).toHaveAttribute("aria-expanded", "true");
  await expect.poll(() => sheetHeightOf(page)).toBeGreaterThan(600);
});

test("the expanded sheet leaves the header and its buttons uncovered", async ({ page }) => {
  await onPhoneWithSheetOpen(page);

  await handleOf(page).click();
  await expect.poll(() => sheetHeightOf(page), "full").toBeGreaterThan(600);

  const header = await boxOf(page.locator("header"));
  expect((await boxOf(panelOf(page))).y).toBeGreaterThanOrEqual(header.y + header.height);
  await expect(page.locator("#refresh")).toBeEnabled();
  await page.locator("#refresh").click({ trial: true });
});

test("on a wide screen the panel has no sheet handle", async ({ page }) => {
  await openWith(page, chain);

  await expect(handleOf(page)).toBeHidden();
});

test("dragged down, the sheet collapses to its handle and the graph takes the room it gave up", async ({ page }) => {
  await onPhoneWithSheetOpen(page);
  const handle = handleOf(page);

  await dragHandle(page, 300);

  await expect(page.getByRole("tablist")).toBeHidden();
  await expect(page.getByRole("tabpanel")).toBeHidden();
  await expect(handle).toHaveAttribute("aria-expanded", "false");
  const [sheet, graph, grip] = [await boxOf(panelOf(page)), await boxOf(page.locator("#graph")), await boxOf(handle)];
  expect(sheet.height, "only the handle").toBeLessThan(grip.height + 8);
  expect(sheet.y + sheet.height, "at the bottom").toBeCloseTo(phone.height, 0);
  expect(graph.y + graph.height, "the graph reaches the handle").toBeCloseTo(sheet.y, 0);
});

test("dragged up from its handle, the hidden sheet opens to its default height, and further up to full", async ({ page }) => {
  await onPhone(page);
  const handle = handleOf(page);

  await dragHandle(page, -300);

  await expect(page.getByRole("tabpanel")).toBeVisible();
  await expectDefaultHeight(page);
  await expect(handle).toHaveAttribute("aria-expanded", "true");

  await dragHandle(page, -300);

  await expect(handle).toHaveAttribute("aria-expanded", "true");
  expect(await sheetHeightOf(page), "over the graph").toBeGreaterThan(600);
});

test("a short drag of the handle leaves the sheet where it was", async ({ page }) => {
  await onPhoneWithSheetOpen(page);

  await dragHandle(page, 40);
  await dragHandle(page, -40);

  await expect(handleOf(page)).toHaveAttribute("aria-expanded", "true");
  await expectDefaultHeight(page);
});

test("taps on the handle step the hidden sheet to its default height, to full and back to hidden", async ({ page }) => {
  await onPhone(page);
  const handle = handleOf(page);

  await handle.click();

  await expect(page.getByRole("tabpanel")).toBeVisible();
  await expectDefaultHeight(page);

  await handle.click();

  await expect(handle).toHaveAttribute("aria-expanded", "true");
  await expect.poll(() => sheetHeightOf(page), "full").toBeGreaterThan(600);

  await handle.click();

  await expect(handle).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("tablist")).toBeHidden();
});

test("scrolling the open tab's content leaves the sheet where it is", async ({ page }) => {
  await onPhoneWithSheetOpen(page);
  const before = await boxOf(panelOf(page));

  await page.locator("#panel .sheet-body").hover();
  await page.mouse.wheel(0, 400);

  await expect.poll(() => page.locator("#panel .sheet-body").evaluate((body) => body.scrollTop)).toBeGreaterThan(0);
  expect(await boxOf(panelOf(page))).toEqual(before);
});

type TouchType = "touchStart" | "touchMove" | "touchEnd";

// Swipes a finger down the sheet's handle by `distance` pixels, in ten moves, through Chromium's DevTools protocol.
const swipeHandle = async (page: Page, distance: number): Promise<void> => {
  const [x, y] = centreOf(await boxOf(handleOf(page)));
  const session = await page.context().newCDPSession(page);
  const touch = (type: TouchType, at: number): Promise<unknown> =>
    session.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y: at }] });
  const moves = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((step) => y + (step * distance) / 10);

  await touch("touchStart", y);
  await moves.reduce((moved: Promise<unknown>, at) => moved.then(() => touch("touchMove", at)), Promise.resolve());
  await touch("touchEnd", y + distance);
};

// A finger on the handle drags the sheet; the browser must not take it as scrolling or zooming the page.
test.describe("on a touch screen", () => {
  test.use(touchScreen);

  test("a finger dragging the handle down collapses the sheet to its handle", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "touch events are sent through Chromium's DevTools protocol");
    await onPhoneWithSheetOpen(page);

    await swipeHandle(page, 300);

    await expect(page.getByRole("tablist")).toBeHidden();
  });
});

// The pointer the handle holds while it is pressed, as the browser numbers it.
const capturedPointerOf = async (page: Page): Promise<number> =>
  handleOf(page).evaluate(
    (handle) =>
      new Promise<number>((resolve) => {
        handle.addEventListener("gotpointercapture", (event) => { resolve(event instanceof PointerEvent ? event.pointerId : -1); }, { once: true });
      }),
  );

// The browser may cancel a press (a call coming in, the page losing focus): the sheet still settles.
test("a drag the browser cancels settles the sheet where it was dragged to", async ({ page }) => {
  await onPhoneWithSheetOpen(page);
  const grip = await boxOf(handleOf(page));
  const captured = capturedPointerOf(page);
  await pressAndMoveHandle(page, 300);

  await handleOf(page).dispatchEvent("pointercancel", { pointerId: await captured, isPrimary: true });

  await expect(page.getByRole("tablist")).toBeHidden();
  expect(await sheetHeightOf(page), "only the handle").toBeLessThan(grip.height + 8);
});

// A second finger touching and leaving the handle neither restarts nor ends the first one's drag.
test("a second pointer on the handle leaves the first one's drag alone", async ({ page }) => {
  await onPhoneWithSheetOpen(page);
  const handle = handleOf(page);
  const [x, y] = centreOf(await boxOf(handle));
  await pressAndMoveHandle(page, 100);

  await handle.dispatchEvent("pointerdown", { pointerId: 99, isPrimary: false, button: 0, clientY: y });
  await handle.dispatchEvent("pointerup", { pointerId: 99, isPrimary: false, button: 0, clientY: y });
  await page.mouse.move(x, y + 300, { steps: 5 });
  await page.mouse.up();

  await expect(page.getByRole("tablist")).toBeHidden();
});

// A drag is over once let go: a later release over the handle, pressed elsewhere, moves nothing.
test("a press that starts off the handle and ends on it leaves the sheet where it is", async ({ page }) => {
  await onPhoneWithSheetOpen(page);
  const handle = handleOf(page);
  await dragHandle(page, 300);
  await handle.press("Enter");
  await expectDefaultHeight(page);

  const [x, y] = centreOf(await boxOf(page.locator("header")));
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(...centreOf(await boxOf(handle)), { steps: 5 });
  await page.mouse.up();

  await expectDefaultHeight(page);
});

// Only the click a release sends ends a drag: a busy browser may handle Enter before the drag's timer
// runs, and that key press still steps the sheet. The keyboard's click (no pointer, detail 0) is sent
// in the same turn as the release, so the order doesn't depend on the machine's speed.
test("Enter on the handle right after a drag steps the sheet, however busy the browser", async ({ page }) => {
  await onPhoneWithSheetOpen(page);
  await pressAndMoveHandle(page, 300);
  await handleOf(page).evaluate((handle) => {
    handle.addEventListener("pointerup", () => handle.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 0 })), { once: true });
  });

  await page.mouse.up();

  await expectDefaultHeight(page);
});

// Only the main button or the first finger drags: a right-button press opens no drag.
test("a right-button drag of the handle leaves the sheet where it is", async ({ page }) => {
  await onPhoneWithSheetOpen(page);
  const [x, y] = centreOf(await boxOf(handleOf(page)));

  await page.mouse.move(x, y);
  await page.mouse.down({ button: "right" });
  await page.mouse.move(x, y + 300, { steps: 10 });
  await page.mouse.up({ button: "right" });

  await expect(page.getByRole("tablist")).toBeVisible();
  await expectDefaultHeight(page);
});

// While the sheet is dragged down, the graph fills the room above it: no gap opens between them.
test("while the sheet is dragged down, the graph reaches it", async ({ page }) => {
  await onPhoneWithSheetOpen(page);

  await pressAndMoveHandle(page, 150);

  const [sheet, graph] = [await boxOf(panelOf(page)), await boxOf(page.locator("#graph"))];
  expect(graph.y + graph.height, "the graph reaches the sheet").toBeGreaterThanOrEqual(sheet.y - 1);
  await page.mouse.up();
});

// A tap gives the graph a new room and fits it there; a drag leaves the graph as the user sees it.
test("a tap on the handle fits the graph to the room the sheet leaves it", async ({ page }) => {
  await onPhone(page);

  await handleOf(page).click();

  await expect(handleOf(page)).toHaveAttribute("aria-expanded", "true");
  const [graph, drawn] = [await boxOf(page.locator("#graph")), await boxOf(page.locator("#viewport"))];
  expect(middleY(drawn), "the drawing centred above the open sheet").toBeCloseTo(middleY(graph), -2);
});

test("a drag of the handle leaves the graph where it is", async ({ page }) => {
  await onPhoneWithSheetOpen(page);
  const before = await boxOf(page.locator("#viewport"));

  await dragHandle(page, 300);

  await expect(page.getByRole("tablist")).toBeHidden();
  expect(await boxOf(page.locator("#viewport"))).toEqual(before);
});

// The browser may take the pointer from the handle before the release (seen once in CI): the drag still ends.
test("a drag whose handle loses the pointer before the release settles the sheet", async ({ page }) => {
  await onPhoneWithSheetOpen(page);
  const captured = capturedPointerOf(page);
  await pressAndMoveHandle(page, 300);

  const pointerId = await captured;
  await handleOf(page).evaluate((handle, id) => {
    handle.releasePointerCapture(id);
  }, pointerId);
  await page.mouse.up();

  await expect(page.getByRole("tablist")).toBeHidden();
  await expect(panelOf(page)).not.toHaveAttribute("data-dragging");
});
