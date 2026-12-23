package graph

import "strings"

// statusFinding reports a router Traefik didn't fully enable, with its reasons.
func statusFinding(n Node, parents map[NodeID][]NodeID) (Finding, bool) {
	level, title := routerProblem(n, parents)
	if n.ID.Kind != KindRouter || title == "" {
		return Finding{}, false
	}
	return routerFinding(n, CheckStatus, level, title, strings.Join(n.Errors, "; ")), true
}

// routerProblem rates router n's status; no title means no problem.
func routerProblem(n Node, parents map[NodeID][]NodeID) (Level, string) {
	if isLeftOutByParent(n, parents) {
		return LevelError, "Child router left out by its parent"
	}
	return statusProblem(n.Status)
}

// isLeftOutByParent reports whether child n serves nothing although its
// status alone would only warn: its parents leave it out of their muxers.
func isLeftOutByParent(n Node, parents map[NodeID][]NodeID) bool {
	return isChild(n, parents) && IsLeftOutAsChild(n.Status) && !IsLeftOutAsRoot(n.Status)
}

// statusProblem rates a status alone. A disabled router serves nothing, one
// with warnings may serve less than configured.
func statusProblem(status Status) (Level, string) {
	switch status {
	case StatusDisabled:
		return LevelError, "Router disabled"
	case StatusWarning:
		return LevelWarning, "Router has warnings"
	case StatusUnknown:
		return LevelWarning, "Router status unknown"
	default:
		return "", ""
	}
}
