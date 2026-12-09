package graph_test

import (
	"errors"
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
