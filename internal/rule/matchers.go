package rule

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

// Names of the matchers looked at beyond parsing: by Evaluate, and by the
// graph for hosts and paths.
const (
	MatcherHost        = "Host"
	MatcherHostRegexp  = "HostRegexp"
	MatcherPath        = "Path"
	MatcherPathPrefix  = "PathPrefix"
	MatcherPathRegexp  = "PathRegexp"
	MatcherQuery       = "Query"
	MatcherQueryRegexp = "QueryRegexp"
)

// Arguments of Traefik's matchers: a single one, as in Host(`example.com`), or
// a name and a value, as in Header(`X-Key`, `secret`).
const (
	singleArgument        = 1
	nameAndValueArguments = 2
)

// matcherArities lists Traefik v3's HTTP matchers (pkg/muxer/http/matcher.go).
func matcherArities() map[string]arity {
	single := arity{singleArgument, singleArgument}
	nameAndValue := arity{nameAndValueArguments, nameAndValueArguments}
	nameWithOptionalValue := arity{singleArgument, nameAndValueArguments} // Query(`mobile`) or Query(`lang`, `en`)
	return map[string]arity{
		"ClientIP":         single,
		"Method":           single,
		MatcherHost:        single,
		MatcherHostRegexp:  single,
		MatcherPath:        single,
		MatcherPathRegexp:  single,
		MatcherPathPrefix:  single,
		"Header":           nameAndValue,
		"HeaderRegexp":     nameAndValue,
		MatcherQuery:       nameWithOptionalValue,
		MatcherQueryRegexp: nameWithOptionalValue,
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
