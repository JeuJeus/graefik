type Lines = { readonly covered: number; readonly total: number };

const colourOf = (percent: number): string =>
  percent >= 90 ? "brightgreen" : percent >= 80 ? "green" : percent >= 70 ? "yellowgreen" : percent >= 60 ? "yellow" : "red";

// The JSON a shields.io endpoint badge reads; the thresholds are those of
// scripts/coverage-badge.sh, so both badges colour alike.
export const badgeOf = ({ covered, total }: Lines): { readonly schemaVersion: 1; readonly label: string; readonly message: string; readonly color: string } => {
  const percent = (100 * covered) / total;
  return { schemaVersion: 1, label: "coverage TS", message: `${percent.toFixed(1)}%`, color: colourOf(percent) };
};
