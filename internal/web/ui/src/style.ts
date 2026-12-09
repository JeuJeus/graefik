// Cytoscape stylesheet: plain data, applied on the canvas (CSP-compatible).
// Kind is shown by shape, status by color.
import type { StylesheetJson } from "cytoscape";

/** Node fill colours, by kind or (for routers) status; the browser tests find nodes by them. */
export const nodeColours = {
  entrypoint: "#1565c0",
  service: "#6a1b9a",
  enabled: "#2e7d32",
  warning: "#ef6c00",
  disabled: "#c62828",
  unknown: "#757575",
} as const;

export const graphStyle: StylesheetJson = [
  {
    selector: "node",
    style: {
      label: "data(label)",
      "font-size": 15,
      color: "#1c2733",
      "text-valign": "bottom",
      "text-margin-y": 6,
      "text-wrap": "wrap",
      "text-max-width": "170px",
      // Edges may pass behind a label; the backing keeps the text readable.
      "text-background-color": "#ffffff",
      "text-background-opacity": 0.85,
      "text-background-padding": "2px",
      "background-color": "#9e9e9e",
      width: 44,
      height: 44,
    },
  },
  {
    selector: "edge",
    style: {
      width: 2.5,
      "line-color": "#7b8794",
      "target-arrow-color": "#7b8794",
      "target-arrow-shape": "triangle",
      "arrow-scale": 1.3,
      "curve-style": "bezier",
    },
  },
  { selector: "node.entrypoint", style: { shape: "round-tag", "background-color": nodeColours.entrypoint } },
  { selector: "node.router", style: { shape: "round-rectangle" } },
  { selector: "node.service", style: { shape: "ellipse", "background-color": nodeColours.service } },
  { selector: "node.enabled", style: { "background-color": nodeColours.enabled } },
  { selector: "node.warning", style: { "background-color": nodeColours.warning } },
  { selector: "node.disabled", style: { "background-color": nodeColours.disabled } },
  { selector: "node.unknown", style: { "background-color": nodeColours.unknown } },
];
