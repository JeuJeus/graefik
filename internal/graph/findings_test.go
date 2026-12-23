package graph_test

import (
	"reflect"
	"testing"

	"github.com/samber/lo"

	"github.com/JeuJeus/graefik/internal/graph"
	"github.com/JeuJeus/graefik/internal/graph/graphtest"
)

// A caller that edits a finding's hosts must not change the router node's.
func TestBuild_FindingHosts_AreNotTheNodes(t *testing.T) {
	router := graphtest.OrderedRouter("app@file", "Host(`a.example`) || HostRegexp(`^b`)", 10)
	router.Status = graph.StatusDisabled
	got := mustBuildRouting(t, graph.Routing{Routers: []graph.Router{router}})

	got.Findings[0].Hosts.Names[0] = "changed"
	got.Findings[0].Hosts.Patterns[0] = "changed"

	node, _ := lo.Find(got.Nodes, func(n graph.Node) bool { return n.ID == routerNode("app@file") })
	want := graph.Hosts{Names: []string{"a.example"}, Patterns: []string{"^b"}}
	if !reflect.DeepEqual(node.Hosts, want) {
		t.Errorf("node Hosts = %+v, want %+v", node.Hosts, want)
	}
}

// publicRouting is routers on the entrypoint web, which the operator declared public.
func publicRouting(routers ...graph.Router) graph.Routing {
	return graph.Routing{
		Routers:           routers,
		EntryPoints:       []graph.EntryPoint{{Name: "web"}},
		PublicEntryPoints: []string{"web"},
	}
}

func basicAuth() graph.Middleware {
	return graph.Middleware{Name: "auth@file", Type: "basicauth", Status: graph.StatusEnabled}
}

func publicWithoutLogin(router string, hosts graph.Hosts) graph.Finding {
	return graph.Finding{
		Level: graph.LevelNote, Router: router, Node: routerNode(router), Hosts: hosts,
		Check: graph.CheckPublicWithoutLogin, Title: "Public router without login", Detail: "public entrypoints: web",
	}
}

func routerNode(name string) graph.NodeID {
	return graph.NodeID{Kind: graph.KindRouter, Name: name}
}

// equalFinding compares findings; hosts as sets of values, where no list and
// an empty one are the same.
func equalFinding(a, b graph.Finding) bool {
	aHosts, bHosts := a.Hosts, b.Hosts
	a.Hosts, b.Hosts = graph.Hosts{}, graph.Hosts{}
	return reflect.DeepEqual(a, b) && hostsEqual(aHosts, bHosts)
}
