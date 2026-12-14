package graph_test

import (
	"fmt"
	"strings"
	"testing"

	"github.com/JeuJeus/graefik/internal/graph"
	"github.com/JeuJeus/graefik/internal/rule"
)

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

// A rule nested deeper than the parser allows is refused like any other
// invalid rule: the router keeps it and says why, nothing panics.
func TestBuild_RouterWithRuleNestedTooDeep_ShowsItAsInvalid(t *testing.T) {
	tooDeep := strings.Repeat("!", rule.MaxRuleDepth+1) + "Host(`a.example`)"
	routers := []graph.Router{{Name: "deep@file", Rule: tooDeep}}

	node := findNode(t, mustBuild(t, routers), routerNodeID("deep@file"))

	if want := fmt.Sprintf("nested deeper than %d levels", rule.MaxRuleDepth); !strings.Contains(node.RuleError, want) {
		t.Errorf("rule error = %q, want it to name the depth limit", node.RuleError)
	}
	if node.Rule != tooDeep {
		t.Error("the router lost its rule")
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

func routerNodeID(name string) graph.NodeID {
	return graph.NodeID{Kind: graph.KindRouter, Name: name}
}
