package rule_test

import (
	"errors"
	"slices"
	"strings"
	"testing"

	"github.com/JeuJeus/graefik/internal/rule"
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
	f.Fuzz(func(t *testing.T, ruleText string) {
		expr, err := rule.ParseRule(ruleText)
		if err != nil && !errors.Is(err, rule.ErrInvalidRule) {
			t.Errorf("ParseRule(%q) error = %v, want ErrInvalidRule", ruleText, err)
		}
		if err == nil && expr == nil {
			t.Errorf("ParseRule(%q) = nil without error", ruleText)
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
	verdicts := []rule.Verdict{rule.VerdictMatch, rule.VerdictNoMatch, rule.VerdictUndecidable}
	f.Fuzz(func(t *testing.T, ruleText, host, path string) {
		expr, err := rule.ParseRule(ruleText)
		if err != nil {
			return
		}
		req := rule.Request{Host: host, Path: path, Query: map[string][]string{"k": {path}}}
		if got := rule.Evaluate(expr, req); !slices.Contains(verdicts, got) {
			t.Errorf("Evaluate(%q, %+v) = %q, want one of %v", ruleText, req, got, verdicts)
		}
	})
}
