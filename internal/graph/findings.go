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

// Check names what found a finding: one per kind of finding, so a reader
// can tell them apart without reading their titles.
type Check string

// Checks, one per kind of finding.
const (
	CheckStatus             Check = "status"               // Traefik didn't fully enable a router
	CheckPublicWithoutLogin Check = "public-without-login" // a public router serves without a login
	CheckLoginElsewhere     Check = "login-elsewhere"      // the login is on other entrypoints only: bypassable
	CheckBeforeLogin        Check = "before-login"         // tried before a router with login: bypassable
	CheckRunsTwice          Check = "runs-twice"           // a middleware on both entrypoint and router
	CheckUnusedService      Check = "unused-service"       // a service no router uses
	CheckUnknownZone        Check = "unknown-zone"         // an unknown-zone entrypoint serves without login
	CheckUnreachableChild   Check = "unreachable-child"    // a child naming hosts its parents never pass
)

// Finding is something about the routing an operator should look at.
type Finding struct {
	Check  Check
	Level  Level
	Node   NodeID // the node it concerns
	Router string // the router it concerns; empty for other nodes
	Hosts  Hosts  // the hosts that router can match
	Title  string // fixed text
	Detail string // may contain untrusted text from Traefik
}

// newExposureView sees the routing as exposure needs it: the edges tell
// which routers are children, the middlewares what protects them, the
// orders which router an entrypoint tries first.
func newExposureView(nodes []Node, edges []Edge, listed []Middleware, orders []RouterOrder) exposureView {
	view := exposureView{
		byID: lo.KeyBy(nodes, func(n Node) NodeID { return n.ID }), edges: edges,
		parents: parentsOf(edges), served: servedRouters(edges), listed: listed, orders: orders,
	}
	routers := lo.Filter(nodes, func(n Node, _ int) bool { return n.ID.Kind == KindRouter })
	view.guards = lo.SliceToMap(routers, func(n Node) (NodeID, Guard) { return n.ID, guardOf(n.Middlewares, listed) })
	view.ways = lo.SliceToMap(routers, func(n Node) (NodeID, []wayIn) { return n.ID, waysInto(n, view) })
	view.byRule = lo.GroupBy(routers, func(n Node) string { return n.Rule })
	view.openOn = routersOpenOn(routers, view.ways)
	return view
}

// findings are what the routing, seen through view, shows an operator should
// look at.
func findings(nodes []Node, view exposureView) []Finding {
	listed, edges := view.listed, view.edges
	return lo.FlatMap(nodes, func(n Node, _ int) []Finding {
		return present(
			lo.T2(statusFinding(n, view.parents)),
			lo.T2(exposureFinding(n, view)),
			lo.T2(bypassFinding(n, view)),
			lo.T2(priorityBypassFinding(n, view)),
			lo.T2(duplicateFinding(n, listed)),
			lo.T2(unusedServiceFinding(n, edges)),
			lo.T2(unknownZoneFinding(n, view)),
			lo.T2(unreachableChildFinding(n, view)),
		)
	})
}

// present are the findings that were found.
func present(candidates ...lo.Tuple2[Finding, bool]) []Finding {
	return lo.FilterMap(candidates, func(c lo.Tuple2[Finding, bool], _ int) (Finding, bool) { return c.Unpack() })
}

// routerFinding is a finding about the router n.
func routerFinding(n Node, check Check, level Level, title, detail string) Finding {
	return Finding{Check: check, Level: level, Node: n.ID, Router: n.ID.Name, Hosts: reachedHosts(n), Title: title, Detail: detail}
}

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

// reachedHosts are the hosts a request can have when it reaches router n:
// a child's as its parents narrow them, a root's its own.
func reachedHosts(n Node) Hosts {
	if n.EffectiveHosts != nil {
		return n.EffectiveHosts.clone()
	}
	return n.Hosts.clone()
}

// statusFinding reports a router Traefik didn't fully enable, with its reasons.
func statusFinding(n Node, parents map[NodeID][]NodeID) (Finding, bool) {
	level, title := routerProblem(n, parents)
	if n.ID.Kind != KindRouter || title == "" {
		return Finding{}, false
	}
	return routerFinding(n, CheckStatus, level, title, strings.Join(n.Errors, "; ")), true
}

// isLeftOut reports whether Traefik serves nothing through router n.
func isLeftOut(n Node, parents map[NodeID][]NodeID) bool {
	if isChild(n, parents) {
		return IsLeftOutAsChild(n.Status)
	}
	return IsLeftOutAsRoot(n.Status)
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

func isChild(n Node, parents map[NodeID][]NodeID) bool {
	return len(parents[n.ID]) > 0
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
