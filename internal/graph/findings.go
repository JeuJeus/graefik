package graph

import "github.com/samber/lo"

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

// findings are what the routing, seen through view, shows an operator should
// look at.
func findings(nodes []Node, view exposureView) []Finding {
	listed, edges := view.listed, view.edges
	return lo.FlatMap(nodes, func(n Node, _ int) []Finding {
		return present(
			lo.T2(statusFinding(n, view.parents)),
			lo.T2(publicWithoutLoginFinding(n, view)),
			lo.T2(loginElsewhereFinding(n, view)),
			lo.T2(beforeLoginFinding(n, view)),
			lo.T2(runsTwiceFinding(n, listed)),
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

// reachedHosts are the hosts a request can have when it reaches router n:
// a child's as its parents narrow them, a root's its own.
func reachedHosts(n Node) Hosts {
	if n.EffectiveHosts != nil {
		return n.EffectiveHosts.clone()
	}
	return n.Hosts.clone()
}
