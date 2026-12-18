export type Tab = "exposure" | "lanes" | "trace";

export type Theme = "light" | "dark";

export type Viewport = { readonly width: number; readonly height: number };

export type Shot = {
  readonly fileName: string;
  readonly theme: Theme;
  readonly viewport: Viewport;
  readonly hasTouch: boolean;
  readonly tab: Tab;
  readonly showsHelp: boolean;
};

const themes: readonly Theme[] = ["light", "dark"];

// Each stem is a device, optionally followed by what it shows; the theme goes between.
type Device = "desktop" | "tablet" | "mobile";

const viewports: Readonly<Record<Device, Viewport>> = {
  desktop: { width: 1920, height: 984 },
  tablet: { width: 1133, height: 744 },
  mobile: { width: 393, height: 851 },
};

type Scene = { readonly device: Device; readonly view: string; readonly tab: Tab; readonly showsHelp: boolean };

const scenes: readonly Scene[] = [
  { device: "desktop", view: "exposure", tab: "exposure", showsHelp: false },
  { device: "desktop", view: "lanes", tab: "lanes", showsHelp: false },
  { device: "desktop", view: "trace-shortcuts", tab: "trace", showsHelp: true },
  { device: "tablet", view: "", tab: "lanes", showsHelp: false },
  { device: "mobile", view: "", tab: "exposure", showsHelp: false },
];

const toFileName = (device: Device, theme: Theme, view: string): string => [device, `${theme}mode`, view].filter((part) => part !== "").join("-") + ".png";

export const shots: readonly Shot[] = scenes.flatMap(({ device, view, tab, showsHelp }) =>
  themes.map((theme) => ({ fileName: toFileName(device, theme, view), theme, viewport: viewports[device], hasTouch: device !== "desktop", tab, showsHelp })),
);
