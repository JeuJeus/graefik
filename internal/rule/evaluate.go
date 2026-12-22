package rule

import (
	"regexp"
	"slices"
	"strings"

	"github.com/samber/lo"
)

// Verdict is whether a rule matches a request. Some matchers look at what a
// URL doesn't carry (headers, method, client IP), so a rule may be undecidable.
type Verdict string

// Verdicts of Evaluate.
const (
	VerdictMatch       Verdict = "match"
	VerdictNoMatch     Verdict = "no match"
	VerdictUndecidable Verdict = "undecidable"
)

// Request is what a rule is evaluated against, in the form Traefik's matchers
// see it.
type Request struct {
	Host  string              // canonical: lower-cased, without port
	Path  string              // Traefik's routing path: non-reserved characters decoded
	Query map[string][]string // decoded query parameters
	TLS   bool                // the client connected with TLS; no matcher reads it, the handler choice does
}

// Evaluate decides whether expr matches req, the way Traefik v3 does. It
// recurses as deep as the rule nests, which MaxRuleDepth bounds.
func Evaluate(expr Expr, req Request) Verdict {
	switch e := expr.(type) {
	case Matcher:
		return evaluateMatcher(e, req)
	case And:
		return kleeneAnd(Evaluate(e.Left, req), Evaluate(e.Right, req))
	case Or:
		return kleeneOr(Evaluate(e.Left, req), Evaluate(e.Right, req))
	case Not:
		return kleeneNot(Evaluate(e.Operand, req))
	default:
		return VerdictUndecidable
	}
}

func evaluateMatcher(m Matcher, req Request) Verdict {
	decide, ok := decidableMatchers()[m.Name]
	if !ok {
		return VerdictUndecidable
	}
	return decide(m.Args, req)
}

// matcherVerdict decides one matcher on a request from its arguments.
type matcherVerdict func(args []string, req Request) Verdict

// decidableMatchers are the matchers a URL carries enough to decide, as
// Traefik v3.8.1 implements them (pkg/muxer/http/matcher.go).
func decidableMatchers() map[string]matcherVerdict {
	return map[string]matcherVerdict{
		MatcherHost: func(args []string, req Request) Verdict { return verdictOf(matchesHost(args[0], req.Host)) },
		MatcherHostRegexp: func(args []string, req Request) Verdict {
			// "" is the CNAME-flattened host, empty with flattening off (the default).
			return regexpVerdict(args[0], req.Host, "")
		},
		MatcherPath:       func(args []string, req Request) Verdict { return verdictOf(req.Path == args[0]) },
		MatcherPathPrefix: func(args []string, req Request) Verdict { return verdictOf(strings.HasPrefix(req.Path, args[0])) },
		MatcherPathRegexp: func(args []string, req Request) Verdict { return regexpVerdict(args[0], req.Path) },
		MatcherQuery:      queryVerdict,
		MatcherQueryRegexp: func(args []string, req Request) Verdict {
			if len(args) == 1 {
				return queryVerdict(args, req)
			}
			return regexpVerdict(args[1], req.Query[args[0]]...)
		},
	}
}

// queryVerdict is Traefik's Query: the key with the given value, or with an
// empty value when none is given.
func queryVerdict(args []string, req Request) Verdict {
	return verdictOf(slices.Contains(req.Query[args[0]], lo.NthOr(args, 1, "")))
}

// regexpVerdict reports whether pattern matches any of texts; a pattern
// Traefik can't compile disables its router, so nothing is decided.
func regexpVerdict(pattern string, texts ...string) Verdict {
	re, err := regexp.Compile(pattern)
	if err != nil {
		return VerdictUndecidable
	}
	return verdictOf(slices.ContainsFunc(texts, re.MatchString))
}

func verdictOf(matches bool) Verdict {
	return lo.Ternary(matches, VerdictMatch, VerdictNoMatch)
}

// matchesHost is Traefik's Host matcher (v3.8.1 pkg/muxer/http/matcher.go
// host), assuming CNAME flattening is off, as it is by default. Traefik
// lower-cases hostExpr first; domainMatches ignores case anyway.
func matchesHost(hostExpr, host string) bool {
	switch {
	case hostExpr == "*":
		return true
	case host == "":
		return false
	default:
		return domainMatches(host, hostExpr) ||
			domainMatches(host, strings.TrimSuffix(hostExpr, ".")) ||
			domainMatches(strings.TrimSuffix(host, "."), hostExpr)
	}
}

// domainMatches is Traefik's DomainMatchHostExpression (v3.8.1 pkg/muxer):
// "*." stands for exactly one label, "**." for one or more.
func domainMatches(domain, hostExpr string) bool {
	if suffix, ok := strings.CutPrefix(hostExpr, "**."); ok {
		return len(domain) > len(suffix)+1 && strings.EqualFold(domain[len(domain)-len(suffix)-1:], "."+suffix)
	}
	if strings.HasPrefix(hostExpr, "*") {
		labels := strings.Split(domain, ".")
		labels[0] = "*"
		return strings.EqualFold(hostExpr, strings.Join(labels, "."))
	}
	return strings.EqualFold(domain, hostExpr)
}

// truth orders verdicts for Kleene logic: And is the lower, Or the higher.
// A verdict's truth is its place from false through unknown to true.
func truth(v Verdict) int {
	return slices.Index([]Verdict{VerdictNoMatch, VerdictUndecidable, VerdictMatch}, v)
}

func kleeneAnd(left, right Verdict) Verdict {
	return lo.Ternary(truth(left) <= truth(right), left, right)
}

func kleeneOr(left, right Verdict) Verdict {
	return lo.Ternary(truth(left) >= truth(right), left, right)
}

func kleeneNot(v Verdict) Verdict {
	negated := map[Verdict]Verdict{VerdictMatch: VerdictNoMatch, VerdictNoMatch: VerdictMatch}
	return lo.ValueOr(negated, v, VerdictUndecidable)
}
