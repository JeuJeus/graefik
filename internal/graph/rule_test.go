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

// An invalid rule doesn't stop the graph: the router shows why its rule
// can't be read.
func TestBuild_RouterWithInvalidRule_KeepsTheParseError(t *testing.T) {
	routers := []graph.Router{
		{Name: "typo@file", Rule: "Hots(`a.example`)"},
		{Name: "fine@file", Rule: "Host(`a.example`)"},
		{Name: "none@file"},
	}

	got := mustBuild(t, routers)

	if ruleError := findNode(t, got, routerNodeID("typo@file")).RuleError; !strings.Contains(ruleError, `unknown matcher "Hots"`) {
		t.Errorf("rule error = %q, want it to name the unknown matcher", ruleError)
	}
	for _, name := range []string{"fine@file", "none@file"} {
		if ruleError := findNode(t, got, routerNodeID(name)).RuleError; ruleError != "" {
			t.Errorf("rule error of %s = %q, want none", name, ruleError)
		}
	}
}

// v2 syntax differs (e.g. Host takes several hosts): reading it as v3 would
// be wrong, so the router says it isn't supported.
func TestBuild_RouterWithV2RuleSyntax_IsNotParsed(t *testing.T) {
	routers := []graph.Router{
		{Name: "old@file", Rule: "Host(`a.example`, `b.example`)", RuleSyntax: "v2"},
		{Name: "new@file", Rule: "Host(`a.example`)", RuleSyntax: "v3"},
	}

	got := mustBuild(t, routers)

	if ruleError := findNode(t, got, routerNodeID("old@file")).RuleError; ruleError != "rule syntax v2 is not supported" {
		t.Errorf("rule error = %q, want v2 not supported", ruleError)
	}
	if ruleError := findNode(t, got, routerNodeID("new@file")).RuleError; ruleError != "" {
		t.Errorf("rule error of v3 router = %q, want none", ruleError)
	}
}

func TestParseRule_WrongArgumentCount_SaysHowManyTheMatcherTakes(t *testing.T) {
	for rule, want := range map[string]string{
		"Header(`X`)":        "matcher Header takes 2 arguments: invalid rule",
		"Host()":             "matcher Host takes 1 argument: invalid rule",
		"Query(`a`,`b`,`c`)": "matcher Query takes 1 to 2 arguments: invalid rule",
	} {
		if _, err := graph.ParseRule(rule); err == nil || err.Error() != want {
			t.Errorf("ParseRule(%q) error = %v, want %q", rule, err, want)
		}
	}
}

func routerNodeID(name string) graph.NodeID {
	return graph.NodeID{Kind: graph.KindRouter, Name: name}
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
