package graph_test

import (
	"slices"
	"testing"

	"github.com/JeuJeus/graefik/internal/graph"
	"github.com/JeuJeus/graefik/internal/graph/graphtest"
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

// Traefik matches a child only after its parent matched, so a child's
// effective hosts are its parent's narrowed by its own.
func TestBuild_ChildRouter_HasItsParentsHostsNarrowedByItsOwn(t *testing.T) {
	names := func(hosts ...string) graph.Hosts { return graph.Hosts{Names: hosts} }
	tests := map[string]struct {
		parentRule, childRule string
		want                  graph.Hosts
	}{
		"child without host":          {"Host(`p.example`)", "PathPrefix(`/api`)", names("p.example")},
		"parent without host":         {"PathPrefix(`/api`)", "Host(`c.example`)", names("c.example")},
		"both name the same host":     {"Host(`a.example`) || Host(`b.example`)", "Host(`a.example`)", names("a.example")},
		"names that never meet":       {"Host(`p.example`)", "Host(`c.example`)", graph.Hosts{}},
		"parent pattern, child name":  {"HostRegexp(`^.+$`)", "Host(`c.example`)", names("c.example")},
		"wildcard parent, child name": {"Host(`*.example`)", "Host(`c.example`)", names("c.example")},
		"child unread":                {"Host(`p.example`)", "Hots(`c.example`)", names("p.example")},
	}
	for name, test := range tests {
		t.Run(name, func(t *testing.T) {
			parent := graphtest.OrderedRouter("parent@file", test.parentRule, 10)
			parent.Service = ""
			child := childOf("child@file", 10)
			child.Rule = test.childRule

			got := mustBuildRouting(t, graph.Routing{Routers: []graph.Router{parent, child}})

			assertEffectiveHosts(t, got, "child@file", test.want)
		})
	}
}

// Through each parent a request may reach the child; a grandchild narrows its parent's effective hosts.
func TestBuild_NestedChildRouters_HaveTheHostsOfEveryWayDown(t *testing.T) {
	p, q := graphtest.OrderedRouter("p@file", "Host(`p.example`) || Host(`a.example`)", 10), graphtest.OrderedRouter("q@file", "Host(`q.example`)", 10)
	p.Service, q.Service = "", ""
	middle := graphtest.OrderedRouter("middle@file", "PathPrefix(`/api`)", 10)
	middle.EntryPoints, middle.Parents, middle.Service = nil, []string{"p@file", "q@file"}, ""
	leaf := graphtest.OrderedRouter("leaf@file", "Host(`a.example`) || Host(`q.example`)", 10)
	leaf.EntryPoints, leaf.Parents = nil, []string{"middle@file"}

	got := mustBuildRouting(t, graph.Routing{Routers: []graph.Router{leaf, middle, q, p}})

	assertEffectiveHosts(t, got, "middle@file", graph.Hosts{Names: []string{"p.example", "a.example", "q.example"}})
	assertEffectiveHosts(t, got, "leaf@file", graph.Hosts{Names: []string{"a.example", "q.example"}})
}

// Traefik disables routers in a loop of parents; nothing narrows their hosts.
func TestBuild_RoutersInALoopOfParents_KeepTheirOwnHosts(t *testing.T) {
	a, b := graphtest.OrderedRouter("a@file", "Host(`a.example`)", 10), graphtest.OrderedRouter("b@file", "Host(`b.example`)", 10)
	a.EntryPoints, a.Parents = nil, []string{"b@file"}
	b.EntryPoints, b.Parents = nil, []string{"a@file"}

	got := mustBuildRouting(t, graph.Routing{Routers: []graph.Router{a, b}})

	assertEffectiveHosts(t, got, "a@file", graph.Hosts{Names: []string{"a.example"}})
	assertEffectiveHosts(t, got, "b@file", graph.Hosts{Names: []string{"b.example"}})
}

func TestBuild_RootRouter_HasNoEffectiveHostsOfItsOwn(t *testing.T) {
	got := mustBuildRouting(t, graph.Routing{Routers: []graph.Router{graphtest.OrderedRouter("a@file", "Host(`a.example`)", 10)}})

	if n := findNode(t, got, graph.NodeID{Kind: graph.KindRouter, Name: "a@file"}); n.EffectiveHosts != nil {
		t.Errorf("EffectiveHosts = %+v, want none: a root router's hosts are its own", *n.EffectiveHosts)
	}
}

func assertEffectiveHosts(t *testing.T, g graph.Graph, router string, want graph.Hosts) {
	t.Helper()
	n := findNode(t, g, graph.NodeID{Kind: graph.KindRouter, Name: router})
	if n.EffectiveHosts == nil || !hostsEqual(*n.EffectiveHosts, want) {
		t.Errorf("EffectiveHosts of %s = %+v, want %+v", router, n.EffectiveHosts, want)
	}
}
