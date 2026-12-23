package graph

import (
	"slices"
	"strings"

	"github.com/samber/lo"

	"github.com/JeuJeus/graefik/internal/rule"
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
// (see ReadRule).
func hostsOf(r Router) Hosts {
	return matchesOf(r, matcherHosts)
}

// matchesOf are the values r's rule can match of one request part, each
// matcher's read by ofMatcher (hosts or paths); none if the rule isn't read.
func matchesOf(r Router, ofMatcher func(rule.Matcher) Hosts) Hosts {
	expr, err := ReadRule(r)
	if err != nil {
		return Hosts{}
	}
	return matchesOfExpr(expr, ofMatcher)
}

// matchesOfExpr recurses as deep as the rule nests, which rule.MaxRuleDepth bounds.
func matchesOfExpr(expr rule.Expr, ofMatcher func(rule.Matcher) Hosts) Hosts {
	switch e := expr.(type) {
	case rule.Matcher:
		return ofMatcher(e)
	case rule.Or:
		return either(matchesOfExpr(e.Left, ofMatcher), matchesOfExpr(e.Right, ofMatcher))
	case rule.And:
		return both(matchesOfExpr(e.Left, ofMatcher), matchesOfExpr(e.Right, ofMatcher))
	default: // Not: a negated value leaves every other value
		return Hosts{Any: true}
	}
}

func matcherHosts(m rule.Matcher) Hosts {
	switch m.Name {
	case rule.MatcherHost:
		return hostHosts(m.Args[0])
	case rule.MatcherHostRegexp:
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

// withEffectiveHosts are nodes, each child router with its effective hosts.
// A router in a loop of parents, which Traefik disables, keeps its own.
func withEffectiveHosts(nodes []Node, parents map[NodeID][]NodeID) []Node {
	own := lo.SliceToMap(nodes, func(n Node) (NodeID, Hosts) { return n.ID, n.Hosts })
	effective := effectiveHosts(own, parents)
	return lo.Map(nodes, func(n Node, _ int) Node {
		if len(parents[n.ID]) == 0 {
			return n
		}
		hosts, resolved := effective[n.ID]
		reached := lo.Ternary(resolved, hosts, n.Hosts).clone()
		n.EffectiveHosts = &reached
		return n
	})
}

// effectiveHosts are, per router, the hosts a request can have when it
// reaches the router: a root's own, a child's its parents' narrowed by its
// own (Traefik matches a child only after its parent). Resolved in passes,
// parents before children, without recursion; loops stay unresolved.
func effectiveHosts(own map[NodeID]Hosts, parents map[NodeID][]NodeID) map[NodeID]Hosts {
	effective := lo.PickBy(own, func(id NodeID, _ Hosts) bool { return len(parents[id]) == 0 })
	for progress := true; progress; {
		progress = false
		for child, childParents := range parents {
			if _, done := effective[child]; done || !allIn(childParents, effective) {
				continue
			}
			effective[child] = throughParents(own[child], childParents, effective)
			progress = true
		}
	}
	return effective
}

func allIn(ids []NodeID, resolved map[NodeID]Hosts) bool {
	return lo.EveryBy(ids, func(id NodeID) bool { _, ok := resolved[id]; return ok })
}

// throughParents are the hosts of every way down to a child: one per parent.
func throughParents(child Hosts, childParents []NodeID, effective map[NodeID]Hosts) Hosts {
	return lo.Reduce(childParents, func(union Hosts, parent NodeID, _ int) Hosts {
		return either(union, narrowed(child, effective[parent]))
	}, Hosts{})
}

// narrowed are the hosts a child's rule lets through of those its parent
// passed. Exact names meet; where either side has patterns or wildcards,
// the child's own names stand in (an approximation: they aren't compared).
func narrowed(child, parent Hosts) Hosts {
	switch {
	case child.Any || namesNone(child):
		return parent.clone()
	case parent.Any || namesNone(parent):
		return child.clone()
	case isVague(child) || isVague(parent):
		return child.clone()
	default:
		return Hosts{Names: lo.Filter(child.Names, func(name string, _ int) bool { return slices.Contains(parent.Names, name) })}
	}
}

// isUnreached reports whether no request host gets through h.
func isUnreached(h Hosts) bool {
	return namesNone(h) && !h.Any
}

// namesNone reports whether h names no host: its rule matches any or wasn't read.
func namesNone(h Hosts) bool {
	return len(h.Names) == 0 && len(h.Patterns) == 0
}

// reachedHosts are the hosts a request can have when it reaches router n:
// a child's as its parents narrow them, a root's its own.
func reachedHosts(n Node) Hosts {
	if n.EffectiveHosts != nil {
		return n.EffectiveHosts.clone()
	}
	return n.Hosts.clone()
}
