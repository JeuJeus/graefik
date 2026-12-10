// Pure: how the UI names an entrypoint: its name and port, and its zone.
import type { NodeJSON } from "./graph.ts";

/** The entrypoint's name and port, e.g. "web :80". */
export const entryPointTitle = (node: NodeJSON): string => `${node.name} ${portOf(node.address ?? "")}`.trim();

const portOf = (address: string): string => {
  const colon = address.lastIndexOf(":");
  return colon < 0 ? "" : address.slice(colon);
};

const zoneNames: Readonly<Record<string, string>> = { public: "Internet", lan: "LAN", unknown: "Unknown reach" };

/** Who can reach the entrypoint, saying so when that is only inferred. */
export const zoneText = (node: NodeJSON): string => {
  const zone = zoneNames[node.zone ?? "unknown"] ?? "Unknown reach";
  return node.zoneSource === "inferred" ? `${zone} (inferred)` : zone;
};
