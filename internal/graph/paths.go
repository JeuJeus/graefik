package graph

import "github.com/JeuJeus/graefik/internal/rule"

// Paths are the request paths a router's rule can match.
type Paths struct {
	Values   []string // from Path and PathPrefix, as written (Traefik matches paths case-sensitively)
	Patterns []string // from PathRegexp, as written
	Any      bool     // some requests match whatever their path
}

// pathsOf are the paths r's rule can match; none if the rule isn't read
// (see ReadRule). They combine as hosts do, so the host walk reads them.
func pathsOf(r Router) Paths {
	matches := matchesOf(r, matcherPaths)
	return Paths{Values: matches.Names, Patterns: matches.Patterns, Any: matches.Any}
}

func matcherPaths(m rule.Matcher) Hosts {
	switch m.Name {
	case rule.MatcherPath, rule.MatcherPathPrefix:
		return Hosts{Names: []string{m.Args[0]}}
	case rule.MatcherPathRegexp:
		return Hosts{Patterns: []string{m.Args[0]}}
	default: // matches regardless of path
		return Hosts{Any: true}
	}
}
