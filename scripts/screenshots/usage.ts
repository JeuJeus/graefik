export type UsageStep = "overview" | "at-risk-only" | "router-selected" | "host-card" | "trace-result" | "lanes-tab" | "selection-cleared" | "exposure-tab" | "light-theme" | "overview-again";

export type UsageFrame = { readonly step: UsageStep; readonly fileName: string; readonly seconds: number };

export const fadeSeconds = 0.4;

export const usageViewport = { width: 1280, height: 720 } as const;

const steps: readonly (readonly [UsageStep, number])[] = [
  ["overview", 1.5],
  ["at-risk-only", 1.8],
  ["router-selected", 1.3],
  ["host-card", 1.3],
  ["trace-result", 2],
  ["lanes-tab", 1.3],
  ["selection-cleared", 1],
  ["exposure-tab", 1],
  ["light-theme", 1.5],
  ["overview-again", 1],
];

export const usageFrames: readonly UsageFrame[] = steps.map(([step, seconds], index) => ({ step, fileName: `usage-${String(index + 1)}.png`, seconds }));

const isLast = (frames: readonly UsageFrame[], index: number): boolean => index === frames.length - 1;

// A frame is shown for its time and then fades into the next one, so its clip is the fade longer.
export const toFfmpegInputs = (frames: readonly UsageFrame[], fadeSeconds: number): readonly string[] =>
  frames.flatMap((frame, index) => ["-loop", "1", "-t", String(isLast(frames, index) ? frame.seconds : frame.seconds + fadeSeconds), "-i", frame.fileName]);

export const sumOfSeconds = (frames: readonly UsageFrame[]): number => frames.reduce((sum, frame) => sum + frame.seconds, 0);

// Ends in the stream [faded]. The fade into frame n starts when the frames before it have been shown.
export const toFilterGraph = (frames: readonly UsageFrame[], fadeSeconds: number): string => {
  const fades = frames.slice(1).map((_, index) => {
    const from = index === 0 ? "[0:v]" : `[f${String(index)}]`;
    const to = isLast(frames, index + 1) ? "[faded]" : `[f${String(index + 1)}]`;
    return `${from}[${String(index + 1)}:v]xfade=transition=fade:duration=${String(fadeSeconds)}:offset=${String(sumOfSeconds(frames.slice(0, index + 1)))}${to}`;
  });
  return fades.join(";");
};
