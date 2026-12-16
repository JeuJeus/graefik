// Pure: which of the Exposure pane's sections its bar marks as current.

/** Where the pane is scrolled to; lengths in pixels, from the viewport's top. */
export type PaneScroll = {
  readonly findingsTop: number;
  readonly barBottom: number;
  readonly scrolled: number;
  readonly left: number;
};

export type Section = "hosts" | "findings";

// A jump leaves a section a little below the bar (the pane's scroll padding).
const justBelow = 12;

export const currentSection = (scroll: PaneScroll): Section =>
  hasReachedBar(scroll) || isAtEnd(scroll) ? "findings" : "hosts";

const hasReachedBar = ({ findingsTop, barBottom }: PaneScroll): boolean => findingsTop <= barBottom + justBelow;

// Under a pixel left is the end too: zoomed pages scroll in fractions.
const isAtEnd = ({ scrolled, left }: PaneScroll): boolean => scrolled > 0 && left < 1;
