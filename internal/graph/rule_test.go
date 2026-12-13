package graph_test

import (
	"strings"
	"testing"

	"github.com/JeuJeus/graefik/internal/graph"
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
