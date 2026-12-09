package graph

import (
	"slices"
	"strings"

	"github.com/samber/lo"
)

// Hosts are the request hosts a router's rule can match.
type Hosts struct {
	Names    []string // from Host, lower-cased as Traefik matches them; may be wildcards like "*.example"
	Patterns []string // from HostRegexp, as written
	Any      bool     // some requests match whatever their host
}

// restrictsNothing reports whether h matches any host and names none.
func (h Hosts) restrictsNothing() bool {
	return h.Any && len(h.Names) == 0 && len(h.Patterns) == 0
}

// clone is h with its own slices, for a value handed out twice.
func (h Hosts) clone() Hosts {
	return Hosts{Names: slices.Clone(h.Names), Patterns: slices.Clone(h.Patterns), Any: h.Any}
}

// hostsOf are the hosts r's rule can match; none if the rule isn't read
// (v2 syntax or unparseable, see ruleError).
func hostsOf(r Router) Hosts {
	if r.RuleSyntax == "v2" {
		return Hosts{}
	}
	expr, err := ParseRule(r.Rule)
	if err != nil {
		return Hosts{}
	}
	return hostsOfExpr(expr)
}

// hostsOfExpr recurses as deep as the rule nests, which ParseRule bounds.
func hostsOfExpr(expr Expr) Hosts {
	switch e := expr.(type) {
	case Matcher:
		return matcherHosts(e)
	case Or:
		return either(hostsOfExpr(e.Left), hostsOfExpr(e.Right))
	case And:
		return both(hostsOfExpr(e.Left), hostsOfExpr(e.Right))
	default: // Not: a negated host leaves every other host
		return Hosts{Any: true}
	}
}

func matcherHosts(m Matcher) Hosts {
	switch m.Name {
	case matcherHost:
		return hostHosts(m.Args[0])
	case matcherHostRegexp:
		return Hosts{Patterns: []string{m.Args[0]}}
	default: // matches regardless of host
		return Hosts{Any: true}
	}
}

// hostHosts are the hosts of Host(host); "*" is Traefik's catch-all.
func hostHosts(host string) Hosts {
	if host == "*" {
		return Hosts{Any: true}
	}
	return Hosts{Names: []string{strings.ToLower(host)}}
}

// either are the hosts of an Or: whatever either side matches.
func either(left, right Hosts) Hosts {
	return Hosts{
		Names:    lo.Uniq(slices.Concat(left.Names, right.Names)),
		Patterns: lo.Uniq(slices.Concat(left.Patterns, right.Patterns)),
		Any:      left.Any || right.Any,
	}
}

// both are the hosts of an And: a side without host restriction leaves the
// other's hosts; two restricting sides are kept together (an approximation:
// listing too many hosts is safer than hiding one).
func both(left, right Hosts) Hosts {
	switch {
	case left.restrictsNothing():
		return right
	case right.restrictsNothing():
		return left
	default:
		hosts := either(left, right)
		hosts.Any = left.Any && right.Any
		return hosts
	}
}
