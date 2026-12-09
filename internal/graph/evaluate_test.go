package graph_test

import (
	"testing"

	"github.com/JeuJeus/graefik/internal/graph"
)

// Cases from Traefik v3.8.1 pkg/muxer/muxer_test.go (DomainMatchHostExpression)
// and pkg/muxer/http/matcher.go (catch-all, empty host, trailing dots).
func TestEvaluate_Host(t *testing.T) {
	for _, test := range []struct {
		desc, rule, host string
		want             graph.Verdict
	}{
		{"exact host", "Host(`example.com`)", "example.com", graph.VerdictMatch},
		{"exact host, case insensitive", "Host(`Example.COM`)", "example.com", graph.VerdictMatch},
		{"exact host, other domain", "Host(`example.com`)", "foo.example.com", graph.VerdictNoMatch},
		{"wildcard, direct subdomain", "Host(`*.example.com`)", "foo.example.com", graph.VerdictMatch},
		{"wildcard, nested subdomain", "Host(`*.example.com`)", "bar.foo.example.com", graph.VerdictNoMatch},
		{"wildcard, apex", "Host(`*.example.com`)", "example.com", graph.VerdictNoMatch},
		{"double wildcard, direct subdomain", "Host(`**.example.com`)", "foo.example.com", graph.VerdictMatch},
		{"double wildcard, nested subdomain", "Host(`**.example.com`)", "bar.foo.example.com", graph.VerdictMatch},
		{"double wildcard, apex", "Host(`**.example.com`)", "example.com", graph.VerdictNoMatch},
		{"double wildcard, empty label", "Host(`**.example.com`)", ".example.com", graph.VerdictNoMatch},
		{"double wildcard, other domain", "Host(`**.example.com`)", "foo.example.org", graph.VerdictNoMatch},
		{"double wildcard, suffix within a label", "Host(`**.example.com`)", "fooexample.com", graph.VerdictNoMatch},
		{"catch-all", "Host(`*`)", "anything.example", graph.VerdictMatch},
		{"catch-all, empty host", "Host(`*`)", "", graph.VerdictMatch},
		{"empty host", "Host(`example.com`)", "", graph.VerdictNoMatch},
		{"rule with trailing dot", "Host(`example.com.`)", "example.com", graph.VerdictMatch},
		{"request with trailing dot", "Host(`example.com`)", "example.com.", graph.VerdictMatch},
	} {
		t.Run(test.desc, func(t *testing.T) {
			assertVerdict(t, test.rule, graph.Request{Host: test.host}, test.want)
		})
	}
}

// Path matchers see Traefik's routing path; PathRegexp is unanchored.
func TestEvaluate_Path(t *testing.T) {
	for _, test := range []struct {
		desc, rule, path string
		want             graph.Verdict
	}{
		{"exact path", "Path(`/api`)", "/api", graph.VerdictMatch},
		{"exact path, longer request", "Path(`/api`)", "/api/v1", graph.VerdictNoMatch},
		{"prefix", "PathPrefix(`/api`)", "/api/v1", graph.VerdictMatch},
		{"prefix without slash boundary", "PathPrefix(`/api`)", "/apix", graph.VerdictMatch},
		{"prefix, other path", "PathPrefix(`/api`)", "/web", graph.VerdictNoMatch},
		{"regexp, unanchored", "PathRegexp(`v[0-9]`)", "/api/v1/x", graph.VerdictMatch},
		{"regexp, anchored", "PathRegexp(`^/v[0-9]$`)", "/api/v1", graph.VerdictNoMatch},
		{"regexp that doesn't compile", "PathRegexp(`(`)", "/api", graph.VerdictUndecidable},
	} {
		t.Run(test.desc, func(t *testing.T) {
			assertVerdict(t, test.rule, graph.Request{Host: "a.example", Path: test.path}, test.want)
		})
	}
}

func TestEvaluate_HostRegexp(t *testing.T) {
	for _, test := range []struct {
		desc, rule, host string
		want             graph.Verdict
	}{
		{"matching host", "HostRegexp(`^[a-z]+\\.example$`)", "app.example", graph.VerdictMatch},
		{"other host", "HostRegexp(`^[a-z]+\\.example$`)", "app.other", graph.VerdictNoMatch},
		// Traefik also tries the CNAME-flattened host, which is "" when
		// flattening is off: a pattern matching "" matches every host.
		{"pattern matching the empty string", "HostRegexp(`^(www\\.)?$`)", "app.other", graph.VerdictMatch},
		{"regexp that doesn't compile", "HostRegexp(`(`)", "app.example", graph.VerdictUndecidable},
	} {
		t.Run(test.desc, func(t *testing.T) {
			assertVerdict(t, test.rule, graph.Request{Host: test.host, Path: "/"}, test.want)
		})
	}
}

// Traefik reads Query* from the URL alone, so a traced URL decides them. One
// argument means the key with an empty value.
func TestEvaluate_Query(t *testing.T) {
	for _, test := range []struct {
		desc, rule string
		query      map[string][]string
		want       graph.Verdict
	}{
		{"key and value", "Query(`lang`, `en`)", map[string][]string{"lang": {"de", "en"}}, graph.VerdictMatch},
		{"other value", "Query(`lang`, `en`)", map[string][]string{"lang": {"de"}}, graph.VerdictNoMatch},
		{"absent key", "Query(`lang`, `en`)", nil, graph.VerdictNoMatch},
		{"key only, empty value", "Query(`debug`)", map[string][]string{"debug": {""}}, graph.VerdictMatch},
		{"key only, with a value", "Query(`debug`)", map[string][]string{"debug": {"1"}}, graph.VerdictNoMatch},
		{"regexp", "QueryRegexp(`lang`, `^e`)", map[string][]string{"lang": {"en"}}, graph.VerdictMatch},
		{"regexp, absent key", "QueryRegexp(`lang`, `.*`)", nil, graph.VerdictNoMatch},
		{"regexp, key only", "QueryRegexp(`debug`)", map[string][]string{"debug": {"1"}}, graph.VerdictNoMatch},
		{"regexp that doesn't compile", "QueryRegexp(`lang`, `(`)", map[string][]string{"lang": {"en"}}, graph.VerdictUndecidable},
	} {
		t.Run(test.desc, func(t *testing.T) {
			assertVerdict(t, test.rule, graph.Request{Host: "a.example", Path: "/", Query: test.query}, test.want)
		})
	}
}

func TestEvaluate_MatchersAURLDoesNotCarry_AreUndecidable(t *testing.T) {
	for _, rule := range []string{
		"Method(`GET`)", "Header(`X-A`, `1`)", "HeaderRegexp(`X-A`, `.*`)", "ClientIP(`10.0.0.0/8`)",
	} {
		t.Run(rule, func(t *testing.T) {
			assertVerdict(t, rule, graph.Request{Host: "a.example", Path: "/"}, graph.VerdictUndecidable)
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
		want graph.Verdict
	}{
		{match + " && " + match, graph.VerdictMatch},
		{match + " && " + noMatch, graph.VerdictNoMatch},
		{noMatch + " && " + undecidable, graph.VerdictNoMatch},
		{undecidable + " && " + noMatch, graph.VerdictNoMatch},
		{match + " && " + undecidable, graph.VerdictUndecidable},
		{noMatch + " || " + noMatch, graph.VerdictNoMatch},
		{noMatch + " || " + match, graph.VerdictMatch},
		{undecidable + " || " + match, graph.VerdictMatch},
		{noMatch + " || " + undecidable, graph.VerdictUndecidable},
		{"!" + match, graph.VerdictNoMatch},
		{"!" + noMatch, graph.VerdictMatch},
		{"!" + undecidable, graph.VerdictUndecidable},
		{"!(" + noMatch + " || " + undecidable + ") && " + match, graph.VerdictUndecidable},
	} {
		t.Run(test.rule, func(t *testing.T) {
			assertVerdict(t, test.rule, graph.Request{Host: "a.example", Path: "/"}, test.want)
		})
	}
}

func assertVerdict(t *testing.T, rule string, req graph.Request, want graph.Verdict) {
	t.Helper()
	expr, err := graph.ParseRule(rule)
	if err != nil {
		t.Fatalf("ParseRule(%q): %v", rule, err)
	}
	if got := graph.Evaluate(expr, req); got != want {
		t.Errorf("Evaluate(%q, %+v) = %q, want %q", rule, req, got, want)
	}
}
