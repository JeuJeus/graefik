export type Theme = "light" | "dark";

export type Viewport = { readonly width: number; readonly height: number };

export type Shot = {
  readonly fileName: string;
  readonly viewport: Viewport;
};

const themes: readonly Theme[] = ["light", "dark"];

// Each stem is a device, optionally followed by what it shows; the theme goes between.
type Device = "desktop" | "tablet" | "mobile";

const viewports: Readonly<Record<Device, Viewport>> = {
  desktop: { width: 1920, height: 984 },
  tablet: { width: 1133, height: 744 },
  mobile: { width: 393, height: 851 },
};

const scenes: readonly (readonly [Device, string])[] = [
  ["desktop", "exposure"],
  ["desktop", "lanes"],
  ["desktop", "trace-shortcuts"],
  ["tablet", ""],
  ["mobile", ""],
];

const toFileName = (device: Device, theme: Theme, view: string): string => [device, `${theme}mode`, view].filter((part) => part !== "").join("-") + ".png";

export const shots: readonly Shot[] = scenes.flatMap(([device, view]) => themes.map((theme) => ({ fileName: toFileName(device, theme, view), viewport: viewports[device] })));
