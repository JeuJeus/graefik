export type UsageStep = "overview" | "at-risk-only" | "router-selected" | "host-card" | "trace-result" | "lanes-tab" | "light-theme" | "overview-again";

export type UsageFrame = { readonly step: UsageStep; readonly fileName: string; readonly seconds: number };

export const usageViewport = { width: 1280, height: 720 } as const;

const steps: readonly (readonly [UsageStep, number])[] = [
  ["overview", 1.5],
  ["at-risk-only", 2],
  ["router-selected", 1.5],
  ["host-card", 1.5],
  ["trace-result", 2],
  ["lanes-tab", 1.5],
  ["light-theme", 1.5],
  ["overview-again", 1],
];

export const usageFrames: readonly UsageFrame[] = steps.map(([step, seconds], index) => ({ step, fileName: `usage-${String(index + 1)}.png`, seconds }));

// ffmpeg's concat demuxer ignores the duration of the last file unless it is listed again.
export const toConcatList = (frames: readonly UsageFrame[]): string =>
  [...frames.flatMap((frame) => [`file '${frame.fileName}'`, `duration ${String(frame.seconds)}`]), `file '${frames.at(-1)?.fileName ?? ""}'`].join("\n");
