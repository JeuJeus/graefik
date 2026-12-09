package graph_test

import (
	"slices"
	"testing"

	"github.com/JeuJeus/graefik/internal/graph"
)

func TestBuild_RouterRules_YieldThePathsTheyCanMatch(t *testing.T) {
	values := func(paths ...string) graph.Paths { return graph.Paths{Values: paths} }
	tests := map[string]struct {
		rule   string
		syntax string
		want   graph.Paths
	}{
		"path prefix":           {"PathPrefix(`/api`)", "", values("/api")},
		"exact path":            {"Path(`/health`)", "", values("/health")},
		"host and path":         {"Host(`a.example`) && PathPrefix(`/api`)", "", values("/api")},
		"either path":           {"PathPrefix(`/api`) || Path(`/ping`)", "", values("/api", "/ping")},
		"same path twice":       {"Path(`/x`) || (Host(`a`) && Path(`/x`))", "", values("/x")},
		"no path":               {"Host(`a.example`)", "", graph.Paths{Any: true}},
		"negated path":          {"!PathPrefix(`/api`)", "", graph.Paths{Any: true}},
		"path or any host":      {"PathPrefix(`/api`) || Host(`a`)", "", graph.Paths{Values: []string{"/api"}, Any: true}},
		"path regexp":           {"PathRegexp(`^/v[0-9]+`)", "", graph.Paths{Patterns: []string{"^/v[0-9]+"}}},
		"case kept as written":  {"PathPrefix(`/API`)", "", values("/API")},
		"unparseable rule":      {"Hots(`a.example`)", "", graph.Paths{}},
		"v2 rules are not read": {"PathPrefix(`/api`)", "v2", graph.Paths{}},
	}
	for name, test := range tests {
		t.Run(name, func(t *testing.T) {
			got := mustBuild(t, []graph.Router{{Name: "a@file", Rule: test.rule, RuleSyntax: test.syntax}})

			if paths := findNode(t, got, routerNodeID("a@file")).Paths; !pathsEqual(paths, test.want) {
				t.Errorf("paths = %+v, want %+v", paths, test.want)
			}
		})
	}
}

func pathsEqual(a, b graph.Paths) bool {
	return slices.Equal(a.Values, b.Values) && slices.Equal(a.Patterns, b.Patterns) && a.Any == b.Any
}
