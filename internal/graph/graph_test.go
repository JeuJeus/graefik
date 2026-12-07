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
