package graph_test

import (
	"errors"
	"reflect"
	"strings"
	"testing"

	"github.com/JeuJeus/graefik/internal/graph"
)

func TestParseRule_SingleMatcher_IsAMatcherWithItsArguments(t *testing.T) {
	assertParsed(t, "Host(`a.example`)", graph.Matcher{Name: "Host", Args: []string{"a.example"}})
	assertParsed(t, `Header("X-Name", "a\"b")`, graph.Matcher{Name: "Header", Args: []string{"X-Name", `a"b`}})
}

// Rules are untrusted: an absurdly long one is refused before parsing.
func TestParseRule_LengthLimit_RefusesLongerRules(t *testing.T) {
	host, orHost := "Host(`a.example`)", " || Host(`a.example`)"
	repeats := (graph.MaxRuleLength - len(host)) / len(orHost)
	atLimit := host + strings.Repeat(orHost, repeats)
	overLimit := atLimit + orHost

	if _, err := graph.ParseRule(atLimit); err != nil {
		t.Errorf("ParseRule(%d bytes): unexpected error %v", len(atLimit), err)
	}
	if _, err := graph.ParseRule(overLimit); !errors.Is(err, graph.ErrInvalidRule) {
		t.Errorf("ParseRule(%d bytes) error = %v, want ErrInvalidRule", len(overLimit), err)
	}
}

func TestParseRule_Operators_FollowTraefikPrecedence(t *testing.T) {
	host := graph.Matcher{Name: "Host", Args: []string{"a.example"}}
	path := graph.Matcher{Name: "PathPrefix", Args: []string{"/api"}}
	method := graph.Matcher{Name: "Method", Args: []string{"GET"}}

	assertParsed(t, "Host(`a.example`) || PathPrefix(`/api`) && !Method(`GET`)",
		graph.Or{Left: host, Right: graph.And{Left: path, Right: graph.Not{Operand: method}}})
	assertParsed(t, "(Host(`a.example`) || PathPrefix(`/api`)) && Method(`GET`)",
		graph.And{Left: graph.Or{Left: host, Right: path}, Right: method})
}

// Traefik accepts each matcher as given, lower, UPPER and Title case.
func TestParseRule_MatcherNameSpellings_AreCanonicalised(t *testing.T) {
	for _, rule := range []string{"hostregexp(`^a$`)", "HOSTREGEXP(`^a$`)", "Hostregexp(`^a$`)", "HostRegexp(`^a$`)"} {
		assertParsed(t, rule, graph.Matcher{Name: "HostRegexp", Args: []string{"^a$"}})
	}
}

func TestParseRule_RulesTraefikRejects_AreInvalid(t *testing.T) {
	for name, rule := range map[string]string{
		"empty":                 "",
		"other mixed case":      "hostRegexp(`^a$`)",
		"unknown matcher":       "Hots(`a.example`)",
		"too few arguments":     "Header(`X-Test`)",
		"too many arguments":    "Host(`a.example`, `b.example`)",
		"no arguments":          "Path()",
		"number argument":       "Host(1)",
		"identifier argument":   "Host(a)",
		"selector call":         "http.Host(`a.example`)",
		"comparison":            "Host(`a`) == Host(`b`)",
		"bitwise or":            "Host(`a`) | Host(`b`)",
		"negative":              "-Host(`a`)",
		"bare string":           "`a.example`",
		"unterminated":          "Host(`a.example`",
		"go syntax beyond rule": "func() {}",
		"double-quoted bad":     `Host("a\q")`,
	} {
		t.Run(name, func(t *testing.T) {
			if _, err := graph.ParseRule(rule); !errors.Is(err, graph.ErrInvalidRule) {
				t.Errorf("ParseRule(%q) error = %v, want ErrInvalidRule", rule, err)
			}
		})
	}
}

func assertParsed(t *testing.T, rule string, want graph.Expr) {
	t.Helper()
	got, err := graph.ParseRule(rule)
	if err != nil {
		t.Fatalf("ParseRule(%q): unexpected error: %v", rule, err)
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("ParseRule(%q) = %#v, want %#v", rule, got, want)
	}
}
