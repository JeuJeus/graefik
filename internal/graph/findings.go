package graph

import (
	"strings"

	"github.com/samber/lo"
)

// Level is how serious a finding is.
type Level string

// Finding levels, most serious first.
const (
	LevelError   Level = "error"
	LevelWarning Level = "warning"
	LevelNote    Level = "note"
)

// Finding is something about the routing an operator should look at.
type Finding struct {
	Level  Level
	Node   NodeID // the node it concerns
	Router string // the router it concerns; empty for other nodes
	Hosts  Hosts  // the hosts that router can match
	Title  string // fixed text
	Detail string // may contain untrusted text from Traefik
}

// findings are what the routing shows an operator should look at: the edges
// tell which routers are children, the middlewares what protects them, the
// orders which router an entrypoint tries first.
func findings(nodes []Node, edges []Edge, listed []Middleware, orders []RouterOrder) []Finding {
	view := exposureView{
		byID: lo.KeyBy(nodes, func(n Node) NodeID { return n.ID }), edges: edges,
		children: childRouters(edges), listed: listed, orders: orders,
	}
	routers := lo.Filter(nodes, func(n Node, _ int) bool { return n.ID.Kind == KindRouter })
	view.ways = lo.SliceToMap(routers, func(n Node) (NodeID, []wayIn) { return n.ID, waysInto(n, view) })
	view.byRule = lo.GroupBy(routers, func(n Node) string { return n.Rule })
	view.openOn = routersOpenOn(routers, view.ways)
	return lo.FlatMap(nodes, func(n Node, _ int) []Finding {
		return present(
			lo.T2(statusFinding(n, view.children[n.ID])),
			lo.T2(exposureFinding(n, view)),
			lo.T2(bypassFinding(n, view)),
			lo.T2(priorityBypassFinding(n, view)),
			lo.T2(duplicateFinding(n, listed)),
			lo.T2(unusedServiceFinding(n, edges)),
			lo.T2(unknownZoneFinding(n, view)),
		)
	})
}

// present are the findings that were found.
func present(candidates ...lo.Tuple2[Finding, bool]) []Finding {
	return lo.FilterMap(candidates, func(c lo.Tuple2[Finding, bool], _ int) (Finding, bool) { return c.Unpack() })
}

// routerFinding is a finding about the router n.
func routerFinding(n Node, level Level, title, detail string) Finding {
	return Finding{Level: level, Node: n.ID, Router: n.ID.Name, Hosts: n.Hosts.clone(), Title: title, Detail: detail}
}

// childRouters are the routers a parent router hands requests to.
func childRouters(edges []Edge) map[NodeID]bool {
	fromRouter := lo.Filter(edges, func(e Edge, _ int) bool { return e.From.Kind == KindRouter && e.To.Kind == KindRouter })
	return lo.SliceToMap(fromRouter, func(e Edge) (NodeID, bool) { return e.To, true })
}

// statusFinding reports a router Traefik didn't fully enable, with its reasons.
func statusFinding(n Node, isChild bool) (Finding, bool) {
	level, title := routerProblem(n.Status, isChild)
	if n.ID.Kind != KindRouter || title == "" {
		return Finding{}, false
	}
	return routerFinding(n, level, title, strings.Join(n.Errors, "; ")), true
}

// isLeftOut reports whether Traefik serves nothing through a router of this
// status.
func isLeftOut(status Status, isChild bool) bool {
	level, _ := routerProblem(status, isChild)
	return level == LevelError
}

// routerProblem rates a router's status; no title means no problem. Traefik
// leaves a child with warnings out of its parent's muxer, so it serves nothing.
func routerProblem(status Status, isChild bool) (Level, string) {
	if isChild && status == StatusWarning {
		return LevelError, "Child router left out by its parent"
	}
	return statusProblem(status)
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
