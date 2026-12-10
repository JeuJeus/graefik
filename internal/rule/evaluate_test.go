package rule_test

import (
	"testing"

	"github.com/JeuJeus/graefik/internal/rule"
)

// Cases from Traefik v3.8.1 pkg/muxer/muxer_test.go (DomainMatchHostExpression)
// and pkg/muxer/http/matcher.go (catch-all, empty host, trailing dots).
func TestEvaluate_Host(t *testing.T) {
	for _, test := range []struct {
		desc, rule, host string
		want             rule.Verdict
	}{
		{"exact host", "Host(`example.com`)", "example.com", rule.VerdictMatch},
		{"exact host, case insensitive", "Host(`Example.COM`)", "example.com", rule.VerdictMatch},
		{"exact host, other domain", "Host(`example.com`)", "foo.example.com", rule.VerdictNoMatch},
		{"wildcard, direct subdomain", "Host(`*.example.com`)", "foo.example.com", rule.VerdictMatch},
		{"wildcard, nested subdomain", "Host(`*.example.com`)", "bar.foo.example.com", rule.VerdictNoMatch},
		{"wildcard, apex", "Host(`*.example.com`)", "example.com", rule.VerdictNoMatch},
		{"double wildcard, direct subdomain", "Host(`**.example.com`)", "foo.example.com", rule.VerdictMatch},
		{"double wildcard, nested subdomain", "Host(`**.example.com`)", "bar.foo.example.com", rule.VerdictMatch},
		{"double wildcard, apex", "Host(`**.example.com`)", "example.com", rule.VerdictNoMatch},
		{"double wildcard, empty label", "Host(`**.example.com`)", ".example.com", rule.VerdictNoMatch},
		{"double wildcard, other domain", "Host(`**.example.com`)", "foo.example.org", rule.VerdictNoMatch},
		{"double wildcard, suffix within a label", "Host(`**.example.com`)", "fooexample.com", rule.VerdictNoMatch},
		{"catch-all", "Host(`*`)", "anything.example", rule.VerdictMatch},
		{"catch-all, empty host", "Host(`*`)", "", rule.VerdictMatch},
		{"empty host", "Host(`example.com`)", "", rule.VerdictNoMatch},
		{"rule with trailing dot", "Host(`example.com.`)", "example.com", rule.VerdictMatch},
		{"request with trailing dot", "Host(`example.com`)", "example.com.", rule.VerdictMatch},
	} {
		t.Run(test.desc, func(t *testing.T) {
			assertVerdict(t, test.rule, rule.Request{Host: test.host}, test.want)
		})
	}
}

// Path matchers see Traefik's routing path; PathRegexp is unanchored.
func TestEvaluate_Path(t *testing.T) {
	for _, test := range []struct {
		desc, rule, path string
		want             rule.Verdict
	}{
		{"exact path", "Path(`/api`)", "/api", rule.VerdictMatch},
		{"exact path, longer request", "Path(`/api`)", "/api/v1", rule.VerdictNoMatch},
		{"prefix", "PathPrefix(`/api`)", "/api/v1", rule.VerdictMatch},
		{"prefix without slash boundary", "PathPrefix(`/api`)", "/apix", rule.VerdictMatch},
		{"prefix, other path", "PathPrefix(`/api`)", "/web", rule.VerdictNoMatch},
		{"regexp, unanchored", "PathRegexp(`v[0-9]`)", "/api/v1/x", rule.VerdictMatch},
		{"regexp, anchored", "PathRegexp(`^/v[0-9]$`)", "/api/v1", rule.VerdictNoMatch},
		{"regexp that doesn't compile", "PathRegexp(`(`)", "/api", rule.VerdictUndecidable},
	} {
		t.Run(test.desc, func(t *testing.T) {
			assertVerdict(t, test.rule, rule.Request{Host: "a.example", Path: test.path}, test.want)
		})
	}
}

func TestEvaluate_HostRegexp(t *testing.T) {
	for _, test := range []struct {
		desc, rule, host string
		want             rule.Verdict
	}{
		{"matching host", "HostRegexp(`^[a-z]+\\.example$`)", "app.example", rule.VerdictMatch},
		{"other host", "HostRegexp(`^[a-z]+\\.example$`)", "app.other", rule.VerdictNoMatch},
		// Traefik also tries the CNAME-flattened host, which is "" when
		// flattening is off: a pattern matching "" matches every host.
		{"pattern matching the empty string", "HostRegexp(`^(www\\.)?$`)", "app.other", rule.VerdictMatch},
		{"regexp that doesn't compile", "HostRegexp(`(`)", "app.example", rule.VerdictUndecidable},
	} {
		t.Run(test.desc, func(t *testing.T) {
			assertVerdict(t, test.rule, rule.Request{Host: test.host, Path: "/"}, test.want)
		})
	}
}

// Traefik reads Query* from the URL alone, so a traced URL decides them. One
// argument means the key with an empty value.
func TestEvaluate_Query(t *testing.T) {
	for _, test := range []struct {
		desc, rule string
		query      map[string][]string
		want       rule.Verdict
	}{
		{"key and value", "Query(`lang`, `en`)", map[string][]string{"lang": {"de", "en"}}, rule.VerdictMatch},
		{"other value", "Query(`lang`, `en`)", map[string][]string{"lang": {"de"}}, rule.VerdictNoMatch},
		{"absent key", "Query(`lang`, `en`)", nil, rule.VerdictNoMatch},
		{"key only, empty value", "Query(`debug`)", map[string][]string{"debug": {""}}, rule.VerdictMatch},
		{"key only, with a value", "Query(`debug`)", map[string][]string{"debug": {"1"}}, rule.VerdictNoMatch},
		{"regexp", "QueryRegexp(`lang`, `^e`)", map[string][]string{"lang": {"en"}}, rule.VerdictMatch},
		{"regexp, absent key", "QueryRegexp(`lang`, `.*`)", nil, rule.VerdictNoMatch},
		{"regexp, key only", "QueryRegexp(`debug`)", map[string][]string{"debug": {"1"}}, rule.VerdictNoMatch},
		{"regexp that doesn't compile", "QueryRegexp(`lang`, `(`)", map[string][]string{"lang": {"en"}}, rule.VerdictUndecidable},
	} {
		t.Run(test.desc, func(t *testing.T) {
			assertVerdict(t, test.rule, rule.Request{Host: "a.example", Path: "/", Query: test.query}, test.want)
		})
	}
}

func TestEvaluate_MatchersAURLDoesNotCarry_AreUndecidable(t *testing.T) {
	for _, ruleText := range []string{
		"Method(`GET`)", "Header(`X-A`, `1`)", "HeaderRegexp(`X-A`, `.*`)", "ClientIP(`10.0.0.0/8`)",
	} {
		t.Run(ruleText, func(t *testing.T) {
			assertVerdict(t, ruleText, rule.Request{Host: "a.example", Path: "/"}, rule.VerdictUndecidable)
		})
	}
}

// Kleene logic: a side that decides the outcome wins over an undecidable one.
func TestEvaluate_Operators(t *testing.T) {
	const (
		match       = "Host(`a.example`)"
		noMatch     = "Host(`b.example`)"
		undecidable = "Method(`GET`)"
	)
	for _, test := range []struct {
		rule string
		want rule.Verdict
	}{
		{match + " && " + match, rule.VerdictMatch},
		{match + " && " + noMatch, rule.VerdictNoMatch},
		{noMatch + " && " + undecidable, rule.VerdictNoMatch},
		{undecidable + " && " + noMatch, rule.VerdictNoMatch},
		{match + " && " + undecidable, rule.VerdictUndecidable},
		{noMatch + " || " + noMatch, rule.VerdictNoMatch},
		{noMatch + " || " + match, rule.VerdictMatch},
		{undecidable + " || " + match, rule.VerdictMatch},
		{noMatch + " || " + undecidable, rule.VerdictUndecidable},
		{"!" + match, rule.VerdictNoMatch},
		{"!" + noMatch, rule.VerdictMatch},
		{"!" + undecidable, rule.VerdictUndecidable},
		{"!(" + noMatch + " || " + undecidable + ") && " + match, rule.VerdictUndecidable},
	} {
		t.Run(test.rule, func(t *testing.T) {
			assertVerdict(t, test.rule, rule.Request{Host: "a.example", Path: "/"}, test.want)
		})
	}
}

func assertVerdict(t *testing.T, ruleText string, req rule.Request, want rule.Verdict) {
	t.Helper()
	expr, err := rule.ParseRule(ruleText)
	if err != nil {
		t.Fatalf("ParseRule(%q): %v", ruleText, err)
	}
	if got := rule.Evaluate(expr, req); got != want {
		t.Errorf("Evaluate(%q, %+v) = %q, want %q", ruleText, req, got, want)
	}
}
