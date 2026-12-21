// How the specs measure what the browser laid out and painted.
import type { Locator, Page } from "@playwright/test";
import { expect } from "./coverage.ts";

export type Area = { readonly x: number; readonly y: number; readonly width: number; readonly height: number };

export const areaOf = async (element: Locator): Promise<Area> => {
  const box = await element.boundingBox();
  expect(box, "not drawn").not.toBeNull();
  return box ?? { x: 0, y: 0, width: 0, height: 0 };
};

// A palette colour as the browser computes it.
export const paletteColourOf = (page: Page, name: string): Promise<string> =>
  page.evaluate((variable) => {
    const probe = document.body.appendChild(document.createElement("i"));
    probe.style.setProperty("color", `var(${variable})`);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  }, name);

export type Box = { x: number; y: number; width: number; height: number };

export const boxOf = async (locator: Locator): Promise<Box> => {
  const box = await locator.boundingBox();
  expect(box, "not drawn").not.toBeNull();
  return box ?? { x: 0, y: 0, width: 0, height: 0 };
};

// The lines an element's text is laid out on, by the tops of its text boxes.
export const linesOf = (element: Locator): Promise<number> =>
  element.evaluate((node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    return new Set([...range.getClientRects()].map((box) => Math.round(box.top))).size;
  });
