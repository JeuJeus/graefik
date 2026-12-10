// Pure: the hosts and paths a router's rule matches, as the UI names them.
import type { NodeJSON } from "./graph.ts";

/** The hosts the rule names, plus "any host" when it matches any; only "any host" when it names none. */
export const hostChoices = (node: NodeJSON): readonly string[] =>
  choices([...(node.hosts ?? []), ...(node.hostPatterns ?? [])], node.anyHost ?? false, "any host");

/** The paths the rule names, plus "" when it matches any; only "" when it names none. */
export const pathChoices = (node: NodeJSON): readonly string[] =>
  choices([...(node.paths ?? []), ...(node.pathPatterns ?? [])], node.anyPath ?? false, "");

// The values a rule names, plus "anything" when it also matches whatever
// the value; only "anything" when it names none.
const choices = (named: readonly string[], matchesAny: boolean, anything: string): readonly string[] =>
  named.length === 0 ? [anything] : [...named, ...(matchesAny ? [anything] : [])];
