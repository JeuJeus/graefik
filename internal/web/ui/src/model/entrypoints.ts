// Pure: how the UI names an entrypoint: its name and port, and its zone.
import type { NodeJSON } from "./graph.ts";

/** The entrypoint's name and port, e.g. "web :80". */
export const entryPointTitle = (node: NodeJSON): string => `${node.name} ${portOf(node.address ?? "")}`.trim();

const portOf = (address: string): string => {
  const colon = address.lastIndexOf(":");
  return colon < 0 ? "" : address.slice(colon);
};

const zoneNames: Readonly<Record<string, string>> = { public: "Internet", lan: "LAN", unknown: "Unknown reach" };

/** A zone's name, e.g. "Internet"; any value that is no known zone reads as an unknown reach. */
export const zoneName = (zone: string | undefined): string => zoneNames[zone ?? "unknown"] ?? "Unknown reach";

/** Who can reach the entrypoint, saying so when that is only inferred. */
export const zoneText = (node: NodeJSON): string => (node.zoneSource === "inferred" ? `${zoneName(node.zone)} (inferred)` : zoneName(node.zone));

/** What a choice of entrypoint reads, e.g. "websecure :443 · LAN, inferred". */
export const entryPointOptionText = (node: NodeJSON): string =>
  `${entryPointTitle(node)} · ${zoneName(node.zone)}${node.zoneSource === "inferred" ? ", inferred" : ""}`;

/** Redirects everything to another entrypoint. */
export const isRedirecting = (node: NodeJSON): boolean => (node.redirectTo ?? "") !== "";
