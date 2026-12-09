package graph

import (
	"slices"
	"strings"
)

// arity is how many arguments a matcher takes.
type arity struct{ min, max int }

func (a arity) allows(count int) bool { return a.min <= count && count <= a.max }

// matcherArities lists Traefik v3's HTTP matchers (pkg/muxer/http/matcher.go).
func matcherArities() map[string]arity {
	return map[string]arity{
		"ClientIP":     {1, 1},
		"Method":       {1, 1},
		"Host":         {1, 1},
		"HostRegexp":   {1, 1},
		"Path":         {1, 1},
		"PathRegexp":   {1, 1},
		"PathPrefix":   {1, 1},
		"Header":       {2, 2},
		"HeaderRegexp": {2, 2},
		"Query":        {1, 2},
		"QueryRegexp":  {1, 2},
	}
}

// canonicalMatcher finds the matcher spelled name. Traefik accepts each
// matcher as given, lower-case, upper-case and title-case (pkg/rules).
func canonicalMatcher(name string) (string, arity, bool) {
	for canonical, matcherArity := range matcherArities() {
		if slices.Contains(spellings(canonical), name) {
			return canonical, matcherArity, true
		}
	}
	return "", arity{}, false
}

func spellings(canonical string) []string {
	lower := strings.ToLower(canonical)
	return []string{canonical, lower, strings.ToUpper(canonical), strings.ToUpper(lower[:1]) + lower[1:]}
}
