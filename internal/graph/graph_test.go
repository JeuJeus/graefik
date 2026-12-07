package graph_test

import (
	"slices"
	"testing"

	"github.com/JeuJeus/traefik-routing-graph/internal/graph"
)

func TestBuild_RouterWithoutMiddlewares_ConnectsEntryPointToRouterToService(t *testing.T) {
	routers := []graph.Router{
		{Name: "web@docker", EntryPoints: []string{"websecure"}, Service: "app@docker"},
	}

	got := graph.Build(routers)

	entryPoint := graph.NodeID{Kind: graph.KindEntryPoint, Name: "websecure"}
	router := graph.NodeID{Kind: graph.KindRouter, Name: "web@docker"}
	service := graph.NodeID{Kind: graph.KindService, Name: "app@docker"}
	want := []graph.Edge{
		{From: entryPoint, To: router},
		{From: router, To: service},
	}
	if !slices.Equal(got.Edges, want) {
		t.Errorf("edges = %v, want %v", got.Edges, want)
	}
}

// Middlewares are shared between routers in Traefik. Drawing them as shared
// nodes would suggest paths that don't exist (r1 → auth → svcB), so they are
// attributes of their router instead of nodes on the path.
func TestBuild_RoutersSharingMiddleware_KeepMiddlewaresOnRouterAndOnlyDrawRealPaths(t *testing.T) {
	routers := []graph.Router{
		{Name: "a@docker", EntryPoints: []string{"websecure"}, Middlewares: []string{"auth@file"}, Service: "svc-a@docker"},
		{Name: "b@docker", EntryPoints: []string{"websecure"}, Middlewares: []string{"auth@file", "compress@file"}, Service: "svc-b@docker"},
	}

	got := graph.Build(routers)

	entryPoint := graph.NodeID{Kind: graph.KindEntryPoint, Name: "websecure"}
	routerA := graph.NodeID{Kind: graph.KindRouter, Name: "a@docker"}
	routerB := graph.NodeID{Kind: graph.KindRouter, Name: "b@docker"}
	wantEdges := []graph.Edge{
		{From: entryPoint, To: routerA},
		{From: routerA, To: graph.NodeID{Kind: graph.KindService, Name: "svc-a@docker"}},
		{From: entryPoint, To: routerB},
		{From: routerB, To: graph.NodeID{Kind: graph.KindService, Name: "svc-b@docker"}},
	}
	if !slices.Equal(got.Edges, wantEdges) {
		t.Errorf("edges = %v, want %v", got.Edges, wantEdges)
	}
	assertMiddlewares(t, got, routerA, []string{"auth@file"})
	assertMiddlewares(t, got, routerB, []string{"auth@file", "compress@file"})
}

func TestBuild_InputChangedAfterwards_GraphIsUnaffected(t *testing.T) {
	middlewares := []string{"auth@file"}
	routers := []graph.Router{
		{Name: "a@docker", EntryPoints: []string{"websecure"}, Middlewares: middlewares, Service: "svc-a@docker"},
	}

	got := graph.Build(routers)
	middlewares[0] = "changed@file"

	assertMiddlewares(t, got, graph.NodeID{Kind: graph.KindRouter, Name: "a@docker"}, []string{"auth@file"})
}

func TestBuild_RoutersSharingEntryPointAndService_ListEachNodeOnce(t *testing.T) {
	routers := []graph.Router{
		{Name: "a@docker", EntryPoints: []string{"websecure"}, Service: "svc@docker"},
		{Name: "b@docker", EntryPoints: []string{"websecure", "web"}, Service: "svc@docker"},
	}

	got := graph.Build(routers)

	want := []graph.NodeID{
		{Kind: graph.KindRouter, Name: "a@docker"},
		{Kind: graph.KindRouter, Name: "b@docker"},
		{Kind: graph.KindEntryPoint, Name: "websecure"},
		{Kind: graph.KindService, Name: "svc@docker"},
		{Kind: graph.KindEntryPoint, Name: "web"},
	}
	gotIDs := make([]graph.NodeID, 0, len(got.Nodes))
	for _, n := range got.Nodes {
		gotIDs = append(gotIDs, n.ID)
	}
	if !slices.Equal(gotIDs, want) {
		t.Errorf("node IDs = %v, want %v", gotIDs, want)
	}
}

func assertMiddlewares(t *testing.T, g graph.Graph, router graph.NodeID, want []string) {
	t.Helper()
	i := slices.IndexFunc(g.Nodes, func(n graph.Node) bool { return n.ID == router })
	if i < 0 {
		t.Fatalf("node %v missing from %v", router, g.Nodes)
	}
	if got := g.Nodes[i].Middlewares; !slices.Equal(got, want) {
		t.Errorf("middlewares of %v = %v, want %v", router, got, want)
	}
}
