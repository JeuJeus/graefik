// Pure: the keyboard shortcuts, one table for both the keys and the help.

export type Action =
  | "search"
  | "next"
  | "previous"
  | "atRisk"
  | "trace"
  | "reload"
  | "clear"
  | "help"
  | "legend"
  | "theme"
  | "exposure"
  | "lanes"
  | "traceTab"
  | "fit"
  | "zoomIn"
  | "zoomOut";

/** A key, what it does as the help says it, and its action. */
export type Shortcut = { readonly key: string; readonly description: string; readonly action: Action };

export const shortcuts: readonly Shortcut[] = [
  { key: "/", description: "Search hosts (on Trace: the URL)", action: "search" },
  { key: "j", description: "Next host", action: "next" },
  { key: "k", description: "Previous host", action: "previous" },
  { key: "a", description: "At-risk hosts only, on or off", action: "atRisk" },
  { key: "t", description: "Trace the selected host", action: "trace" },
  { key: "1", description: "Exposure tab", action: "exposure" },
  { key: "2", description: "Lanes tab", action: "lanes" },
  { key: "3", description: "Trace tab", action: "traceTab" },
  { key: "0", description: "Fit the graph to the window", action: "fit" },
  { key: "+", description: "Zoom in", action: "zoomIn" },
  { key: "-", description: "Zoom out", action: "zoomOut" },
  { key: "r", description: "Reload from Traefik", action: "reload" },
  { key: "d", description: "Next theme: system, light, dark", action: "theme" },
  { key: "Escape", description: "Clear the search and the selection", action: "clear" },
  { key: "l", description: "Legend of the graph, open or closed", action: "legend" },
  { key: "?", description: "These keys", action: "help" },
];

/** A key pressed: modified with Ctrl, Alt or Meta (Shift makes "?" and "+"), typed into a field. */
export type Press = { readonly key: string; readonly modified: boolean; readonly typing: boolean };

export const actionFor = (press: Press): Action | undefined =>
  isForUs(press) ? shortcuts.find((shortcut) => shortcut.key === press.key)?.action : undefined;

// Modified keys stay the browser's; in a field only Escape leaves it.
const isForUs = (press: Press): boolean => !press.modified && (!press.typing || press.key === "Escape");

/** How the help writes a key: as printed on the keyboard. */
export const keyLabel = (key: string): string => (key === "Escape" ? "Esc" : key);
