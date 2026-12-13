// Pure: the colour theme chosen with the header button.

/** The system's light or dark, or one of them whatever the system says. */
export type Theme = "system" | "light" | "dark";

const themes: readonly Theme[] = ["system", "light", "dark"];

export const themeAfter = (theme: Theme): Theme => themes[(themes.indexOf(theme) + 1) % themes.length] ?? "system";

export const themeLabel = (theme: Theme): string => `Theme: ${theme}`;

/** The theme a stored value names; the stored value is untrusted, anything unknown is the system's. */
export const themeOf = (stored: string | null): Theme => (stored === "light" || stored === "dark" ? stored : "system");
