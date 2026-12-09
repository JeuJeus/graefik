package graph

import (
	"fmt"
	"slices"
	"strings"
)

// arity is how many arguments a matcher takes.
type arity struct{ min, max int }

func (a arity) allows(count int) bool { return a.min <= count && count <= a.max }

// String reads "1 argument", "2 arguments" or "1 to 2 arguments".
func (a arity) String() string {
	switch {
	case a.min != a.max:
		return fmt.Sprintf("%d to %d arguments", a.min, a.max)
	case a.min == 1:
		return "1 argument"
	default:
		return fmt.Sprintf("%d arguments", a.min)
	}
}

// Matcher names the graph looks at beyond parsing.
const (
	matcherHost        = "Host"
	matcherHostRegexp  = "HostRegexp"
	matcherPath        = "Path"
	matcherPathPrefix  = "PathPrefix"
	matcherPathRegexp  = "PathRegexp"
	matcherQuery       = "Query"
	matcherQueryRegexp = "QueryRegexp"
)

// matcherArities lists Traefik v3's HTTP matchers (pkg/muxer/http/matcher.go).
func matcherArities() map[string]arity {
	return map[string]arity{
		"ClientIP":         {1, 1},
		"Method":           {1, 1},
		matcherHost:        {1, 1},
		matcherHostRegexp:  {1, 1},
		matcherPath:        {1, 1},
		matcherPathRegexp:  {1, 1},
		matcherPathPrefix:  {1, 1},
		"Header":           {2, 2},
		"HeaderRegexp":     {2, 2},
		matcherQuery:       {1, 2},
		matcherQueryRegexp: {1, 2},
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
