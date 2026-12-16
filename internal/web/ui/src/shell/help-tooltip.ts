// The tooltip a help button opens beside it, filled with what its box needs explained.
import type { Help } from "../graph/scene.ts";
import { tooltipAt } from "../graph/viewport.ts";
import type { Page } from "./page.ts";

const labels: Readonly<Record<Help["topic"], string>> = {
  placeholder: "About the placeholder service",
  "default-service": "About this unused service",
};

export const openHelp = (page: Page, anchor: Element, help: Help): void => {
  fill(page, help);
  const tooltip = page.nodeHelp;
  tooltip.showPopover(); // it has no size before
  const window = tooltip.ownerDocument.documentElement;
  const at = tooltipAt(anchor.getBoundingClientRect(), { width: tooltip.offsetWidth, height: tooltip.offsetHeight }, { width: window.clientWidth, height: window.clientHeight });
  tooltip.style.setProperty("left", `${String(at.x)}px`);
  tooltip.style.setProperty("top", `${String(at.y)}px`);
  tooltip.focus();
};

const fill = (page: Page, help: Help): void => {
  page.nodeHelp.setAttribute("aria-label", labels[help.topic]);
  page.placeholderHelp.toggleAttribute("hidden", help.topic !== "placeholder");
  page.defaultServiceHelp.toggleAttribute("hidden", help.topic !== "default-service");
  page.defaultServiceText.textContent = help.topic === "default-service" ? help.detail : "";
};
