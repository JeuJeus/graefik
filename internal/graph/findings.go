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
	Router string // the router it concerns
	Hosts  Hosts  // the hosts that router can match
	Title  string // fixed text
	Detail string // may contain untrusted text from Traefik
}

// findings are what the nodes show an operator should look at.
func findings(nodes []Node) []Finding {
	return lo.FilterMap(nodes, func(n Node, _ int) (Finding, bool) { return statusFinding(n) })
}

// statusFinding reports a router Traefik didn't fully enable, with its reasons.
func statusFinding(n Node) (Finding, bool) {
	level, title := statusProblem(n.Status)
	if n.ID.Kind != KindRouter || title == "" {
		return Finding{}, false
	}
	return Finding{
		Level:  level,
		Router: n.ID.Name,
		Hosts:  n.Hosts,
		Title:  title,
		Detail: strings.Join(n.Errors, "; "),
	}, true
}

// statusProblem rates a router status; no title means no problem. A disabled
// router serves nothing, one with warnings may serve less than configured.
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
