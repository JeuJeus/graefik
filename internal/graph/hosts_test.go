package graph_test

import (
	"slices"
	"testing"

	"github.com/JeuJeus/graefik/internal/graph"
)

func TestBuild_RouterWithHostRule_ListsTheHostLowerCased(t *testing.T) {
	got := mustBuild(t, []graph.Router{{Name: "a@file", Rule: "Host(`Shop.Example`)"}})

	assertHosts(t, got, "a@file", graph.Hosts{Names: []string{"shop.example"}})
}

func TestBuild_RouterRules_YieldTheHostsTheyCanMatch(t *testing.T) {
	names := func(hosts ...string) graph.Hosts { return graph.Hosts{Names: hosts} }
	tests := map[string]struct {
		rule string
		want graph.Hosts
	}{
		"either host":            {"Host(`a.example`) || Host(`b.example`)", names("a.example", "b.example")},
		"host and path":          {"Host(`a.example`) && PathPrefix(`/api`)", names("a.example")},
		"path and host":          {"PathPrefix(`/api`) && Host(`a.example`)", names("a.example")},
		"same host twice":        {"Host(`a.example`) || (Host(`A.example`) && Path(`/x`))", names("a.example")},
		"wildcard host":          {"Host(`*.Example`)", names("*.example")},
		"no host":                {"PathPrefix(`/api`)", graph.Hosts{Any: true}},
		"catch-all host":         {"Host(`*`)", graph.Hosts{Any: true}},
		"negated host":           {"!Host(`a.example`)", graph.Hosts{Any: true}},
		"host or any path":       {"Host(`a.example`) || PathPrefix(`/`)", graph.Hosts{Names: []string{"a.example"}, Any: true}},
		"host regexp as pattern": {"HostRegexp(`^.+\\.example$`)", graph.Hosts{Patterns: []string{"^.+\\.example$"}}},
		"host and host regexp":   {"Host(`a.example`) && HostRegexp(`^a`)", graph.Hosts{Names: []string{"a.example"}, Patterns: []string{"^a"}}},
		"unparseable rule":       {"Hots(`a.example`)", graph.Hosts{}},
	}
	for name, test := range tests {
		t.Run(name, func(t *testing.T) {
			got := mustBuild(t, []graph.Router{{Name: "a@file", Rule: test.rule}})

			assertHosts(t, got, "a@file", test.want)
		})
	}
}

// v2 rules aren't read (see RuleError), so they yield no hosts.
func TestBuild_RouterWithV2RuleSyntax_HasNoHosts(t *testing.T) {
	got := mustBuild(t, []graph.Router{{Name: "a@file", Rule: "Host(`a.example`)", RuleSyntax: "v2"}})

	assertHosts(t, got, "a@file", graph.Hosts{})
}

func hostsEqual(a, b graph.Hosts) bool {
	return slices.Equal(a.Names, b.Names) && slices.Equal(a.Patterns, b.Patterns) && a.Any == b.Any
}

func assertHosts(t *testing.T, g graph.Graph, router string, want graph.Hosts) {
	t.Helper()
	if got := findNode(t, g, routerNodeID(router)).Hosts; !hostsEqual(got, want) {
		t.Errorf("hosts of %s = %+v, want %+v", router, got, want)
	}
}
