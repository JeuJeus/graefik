// The crops docs/markings.md shows: one box of the demo routing (e2e/dynamic.yaml)
// per marking, or the Exposure tab's findings, found by its accessible name.
export type MarkingShot = {
  readonly fileName: string;
  /** The accessible name of the box in the graph; none for the findings. */
  readonly box?: string;
};

export const markingShots: readonly MarkingShot[] = [
  { fileName: "findings.png" },
  { fileName: "risk-red.png", box: "clocktower.localhost/health, no login" },
  { fileName: "risk-amber.png", box: "hillvalley.localhost, no login" },
  { fileName: "risk-plain.png", box: "clocktower.localhost, admin-chain" },
  { fileName: "disabled.png", box: "hell.localhost" },
  { fileName: "unknown-zone.png", box: "spare :1985, Unknown reach, no middlewares" },
  { fileName: "unused-service.png", box: "hoverboard@file" },
];
