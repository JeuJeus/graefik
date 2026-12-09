package graph_test

import (
	"errors"
	"slices"
	"strings"
	"testing"

	"github.com/JeuJeus/graefik/internal/graph"
)

// Rules come from anyone who can set a Docker label: parsing must never
// panic, whatever the input, and fail only with ErrInvalidRule.
func FuzzParseRule(f *testing.F) {
	for _, seed := range []string{
		"Host(`a.example`) && PathPrefix(`/api`)",
		"!(Host(`a`) || HostRegexp(`^.+$`)) && Header(`X`, \"y\")",
		"Query(`a`) || QUERY(`a`, `b`)",
		strings.Repeat("(", 5000) + "Host(`a`)" + strings.Repeat(")", 5000),
		strings.Repeat("!", 10000) + "Host(`a`)",
		"Host(`a`) &&",
		"<img src=x onerror=alert(1)>",
	} {
		f.Add(seed)
	}
	f.Fuzz(func(t *testing.T, rule string) {
		expr, err := graph.ParseRule(rule)
		if err != nil && !errors.Is(err, graph.ErrInvalidRule) {
			t.Errorf("ParseRule(%q) error = %v, want ErrInvalidRule", rule, err)
		}
		if err == nil && expr == nil {
			t.Errorf("ParseRule(%q) = nil without error", rule)
		}
	})
}

// Rules, their regexes and traced URLs are all untrusted: evaluating any
// parsed rule on any request must never panic and always give a verdict.
func FuzzEvaluate(f *testing.F) {
	for _, seed := range []struct{ rule, host, path string }{
		{"Host(`*.a.example`) && PathPrefix(`/api`)", "x.a.example", "/api/v1"},
		{"HostRegexp(`^(a|b)+$`) || PathRegexp(`(`)", "", ""},
		{"!Query(`k`) && QueryRegexp(`k`, `v+`) && Method(`GET`)", "a.", "/?k=v"},
		{"Host(`**.example`)", ".example", "/"},
	} {
		f.Add(seed.rule, seed.host, seed.path)
	}
	verdicts := []graph.Verdict{graph.VerdictMatch, graph.VerdictNoMatch, graph.VerdictUndecidable}
	f.Fuzz(func(t *testing.T, rule, host, path string) {
		expr, err := graph.ParseRule(rule)
		if err != nil {
			return
		}
		req := graph.Request{Host: host, Path: path, Query: map[string][]string{"k": {path}}}
		if got := graph.Evaluate(expr, req); !slices.Contains(verdicts, got) {
			t.Errorf("Evaluate(%q, %+v) = %q, want one of %v", rule, req, got, verdicts)
		}
	})
}

// Traced URLs are untrusted: RequestOf must never panic, fail only with
// ErrInvalidURL, and otherwise route a path starting with "/".
func FuzzRequestOf(f *testing.F) {
	for _, seed := range []string{
		"https://a.example/x/..;p/%2e%2E/%61dmin?a=1;b=2#f",
		"http://[::1]:80/a%2fb%25",
		"https://a.example//./%",
		"https:///x",
	} {
		f.Add(seed, true, false)
	}
	f.Fuzz(func(t *testing.T, rawURL string, sanitizePath, encodeQuerySemicolons bool) {
		options := graph.RequestOptions{SanitizePath: sanitizePath, EncodeQuerySemicolons: encodeQuerySemicolons}
		req, err := graph.RequestOf(rawURL, options)
		if err != nil && !errors.Is(err, graph.ErrInvalidURL) {
			t.Errorf("RequestOf(%q) error = %v, want ErrInvalidURL", rawURL, err)
		}
		if err == nil && !strings.HasPrefix(req.Path, "/") {
			t.Errorf("RequestOf(%q).Path = %q, want a leading /", rawURL, req.Path)
		}
	})
}
