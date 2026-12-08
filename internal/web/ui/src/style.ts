// Cytoscape stylesheet: plain data, applied on the canvas (CSP-compatible).
// Kind is shown by shape, status by color.
import type { StylesheetJson } from "cytoscape";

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
  { selector: "node.entrypoint", style: { shape: "round-tag", "background-color": "#1565c0" } },
  { selector: "node.router", style: { shape: "round-rectangle" } },
  { selector: "node.service", style: { shape: "ellipse", "background-color": "#6a1b9a" } },
  { selector: "node.enabled", style: { "background-color": "#2e7d32" } },
  { selector: "node.warning", style: { "background-color": "#ef6c00" } },
  { selector: "node.disabled", style: { "background-color": "#c62828" } },
  { selector: "node.unknown", style: { "background-color": "#757575" } },
];
