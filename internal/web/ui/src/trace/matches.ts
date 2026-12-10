// Pure: the hosts and paths a router's rule matches, as the UI names them.
import type { HostsJSON, NodeJSON } from "../model/graph.ts";

/** How the UI names the hosts of a rule that matches any. */
export const anyHost = "any host";

/** The hosts the rule names, plus anyHost when it matches any; only anyHost when it names none. */
export const hostChoices = (node: NodeJSON): readonly string[] =>
  choices([...(node.hosts ?? []), ...(node.hostPatterns ?? [])], node.anyHost ?? false, anyHost);

/**
 * The hosts a request can have when it reaches the router: a child's as its
 * parents narrow them (none if no request reaches it), a root's its own.
 */
export const reachedHostChoices = (node: NodeJSON): readonly string[] => {
  const effective = node.effectiveHosts;
  if (effective === undefined) return hostChoices(node);
  return isUnreached(effective) ? [] : hostChoices({ ...node, ...hostsOf(effective) });
};

const isUnreached = (hosts: HostsJSON): boolean =>
  (hosts.hosts ?? []).length === 0 && (hosts.hostPatterns ?? []).length === 0 && hosts.anyHost !== true;

const hostsOf = (hosts: HostsJSON): HostsJSON => ({
  hosts: hosts.hosts ?? [],
  hostPatterns: hosts.hostPatterns ?? [],
  anyHost: hosts.anyHost ?? false,
});

/** The paths the rule names, plus "" when it matches any; only "" when it names none. */
export const pathChoices = (node: NodeJSON): readonly string[] =>
  choices([...(node.paths ?? []), ...(node.pathPatterns ?? [])], node.anyPath ?? false, "");

// The values a rule names, plus "anything" when it also matches whatever
// the value; only "anything" when it names none.
const choices = (named: readonly string[], matchesAny: boolean, anything: string): readonly string[] =>
  named.length === 0 ? [anything] : [...named, ...(matchesAny ? [anything] : [])];
