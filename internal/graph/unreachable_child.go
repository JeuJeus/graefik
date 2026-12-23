package graph

import (
	"strings"

	"github.com/samber/lo"
)

// unreachableChildFinding reports a child whose own hosts its parents never
// pass, so no request reaches it. A child whose rule names no host (or
// wasn't read) is not one: it narrows nothing.
func unreachableChildFinding(n Node, view exposureView) (Finding, bool) {
	if n.EffectiveHosts == nil || !isUnreached(*n.EffectiveHosts) || namesNone(n.Hosts) {
		return Finding{}, false
	}
	passed := lo.Uniq(lo.FlatMap(view.parents[n.ID], func(parent NodeID, _ int) []string {
		return reachedHosts(view.byID[parent]).Names
	}))
	detail := "its hosts: " + strings.Join(n.Hosts.Names, ", ") + "; its parents pass: " + strings.Join(passed, ", ")
	return routerFinding(n, CheckUnreachableChild, LevelWarning, "Child router no request reaches", detail), true
}
