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
// (see readRule).
func hostsOf(r Router) Hosts {
	return matchesOf(r, matcherHosts)
}

// matchesOf are the values r's rule can match of one request part, each
// matcher's read by ofMatcher (hosts or paths); none if the rule isn't read.
func matchesOf(r Router, ofMatcher func(Matcher) Hosts) Hosts {
	expr, err := readRule(r)
	if err != nil {
		return Hosts{}
	}
	return matchesOfExpr(expr, ofMatcher)
}

// matchesOfExpr recurses as deep as the rule nests, which ParseRule bounds.
func matchesOfExpr(expr Expr, ofMatcher func(Matcher) Hosts) Hosts {
	switch e := expr.(type) {
	case Matcher:
		return ofMatcher(e)
	case Or:
		return either(matchesOfExpr(e.Left, ofMatcher), matchesOfExpr(e.Right, ofMatcher))
	case And:
		return both(matchesOfExpr(e.Left, ofMatcher), matchesOfExpr(e.Right, ofMatcher))
	default: // Not: a negated value leaves every other value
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
