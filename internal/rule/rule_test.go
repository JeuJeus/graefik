package rule_test

import (
	"errors"
	"reflect"
	"strings"
	"testing"

	"github.com/JeuJeus/graefik/internal/rule"
)

func TestParseRule_SingleMatcher_IsAMatcherWithItsArguments(t *testing.T) {
	assertParsed(t, "Host(`a.example`)", rule.Matcher{Name: "Host", Args: []string{"a.example"}})
	assertParsed(t, `Header("X-Name", "a\"b")`, rule.Matcher{Name: "Header", Args: []string{"X-Name", `a"b`}})
}

// Rules are untrusted: an absurdly long one is refused before parsing. The
// rules are one long argument, not a long chain: a chain would nest too deep.
func TestParseRule_LengthLimit_RefusesLongerRules(t *testing.T) {
	const wrapper = "Host(``)"
	atLimit := "Host(`" + strings.Repeat("a", rule.MaxRuleLength-len(wrapper)) + "`)"
	overLimit := "Host(`" + strings.Repeat("a", rule.MaxRuleLength-len(wrapper)+1) + "`)"

	if _, err := rule.ParseRule(atLimit); err != nil {
		t.Errorf("ParseRule(%d bytes): unexpected error %v", len(atLimit), err)
	}
	if _, err := rule.ParseRule(overLimit); !errors.Is(err, rule.ErrInvalidRule) {
		t.Errorf("ParseRule(%d bytes) error = %v, want ErrInvalidRule", len(overLimit), err)
	}
}

// Rules are untrusted: one nested deeper than MaxRuleDepth is refused, so
// every function that follows a parsed rule's nesting is bounded by that
// depth, not by the length limit.
func TestParseRule_DepthLimit_RefusesDeeperRules(t *testing.T) {
	host := "Host(`a.example`)"
	nestings := map[string]func(levels int) string{
		"!":  func(levels int) string { return strings.Repeat("!", levels) + host },
		"()": func(levels int) string { return strings.Repeat("(", levels) + host + strings.Repeat(")", levels) },
		"&&": func(levels int) string { return host + strings.Repeat(" && "+host, levels) },
		"||": func(levels int) string { return host + strings.Repeat(" || "+host, levels) },
	}
	for name, nested := range nestings {
		if _, err := rule.ParseRule(nested(rule.MaxRuleDepth)); err != nil {
			t.Errorf("%s nested %d levels: unexpected error %v", name, rule.MaxRuleDepth, err)
		}
		if _, err := rule.ParseRule(nested(rule.MaxRuleDepth + 1)); !errors.Is(err, rule.ErrInvalidRule) {
			t.Errorf("%s nested %d levels: error = %v, want ErrInvalidRule", name, rule.MaxRuleDepth+1, err)
		}
	}
}

func TestParseRule_Operators_FollowTraefikPrecedence(t *testing.T) {
	host := rule.Matcher{Name: "Host", Args: []string{"a.example"}}
	path := rule.Matcher{Name: "PathPrefix", Args: []string{"/api"}}
	method := rule.Matcher{Name: "Method", Args: []string{"GET"}}

	assertParsed(t, "Host(`a.example`) || PathPrefix(`/api`) && !Method(`GET`)",
		rule.Or{Left: host, Right: rule.And{Left: path, Right: rule.Not{Operand: method}}})
	assertParsed(t, "(Host(`a.example`) || PathPrefix(`/api`)) && Method(`GET`)",
		rule.And{Left: rule.Or{Left: host, Right: path}, Right: method})
}

// Traefik accepts each matcher as given, lower, UPPER and Title case.
func TestParseRule_MatcherNameSpellings_AreCanonicalised(t *testing.T) {
	for _, ruleText := range []string{"hostregexp(`^a$`)", "HOSTREGEXP(`^a$`)", "Hostregexp(`^a$`)", "HostRegexp(`^a$`)"} {
		assertParsed(t, ruleText, rule.Matcher{Name: "HostRegexp", Args: []string{"^a$"}})
	}
}

func TestParseRule_RulesTraefikRejects_AreInvalid(t *testing.T) {
	for name, ruleText := range map[string]string{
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
			if _, err := rule.ParseRule(ruleText); !errors.Is(err, rule.ErrInvalidRule) {
				t.Errorf("ParseRule(%q) error = %v, want ErrInvalidRule", ruleText, err)
			}
		})
	}
}

func TestParseRule_WrongArgumentCount_SaysHowManyTheMatcherTakes(t *testing.T) {
	for ruleText, want := range map[string]string{
		"Header(`X`)":        "matcher Header takes 2 arguments: invalid rule",
		"Host()":             "matcher Host takes 1 argument: invalid rule",
		"Query(`a`,`b`,`c`)": "matcher Query takes 1 to 2 arguments: invalid rule",
	} {
		if _, err := rule.ParseRule(ruleText); err == nil || err.Error() != want {
			t.Errorf("ParseRule(%q) error = %v, want %q", ruleText, err, want)
		}
	}
}

func assertParsed(t *testing.T, ruleText string, want rule.Expr) {
	t.Helper()
	got, err := rule.ParseRule(ruleText)
	if err != nil {
		t.Fatalf("ParseRule(%q): unexpected error: %v", ruleText, err)
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("ParseRule(%q) = %#v, want %#v", ruleText, got, want)
	}
}
