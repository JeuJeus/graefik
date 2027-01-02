// The years of the About dialog's copyright notice.

/** From the first year of publication to the current one; the first year alone until a later one starts. */
export const copyrightYears = (first: number, current: number): string => (current > first ? `${String(first)}–${String(current)}` : String(first));
