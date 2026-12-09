package graph_test

import (
	"errors"
	"slices"
	"testing"

	"github.com/JeuJeus/graefik/internal/graph"
)

func TestBuild_ListedEntryPoint_KeepsAddressMiddlewaresAndRedirectOnItsNode(t *testing.T) {
	routing := graph.Routing{
		Routers: []graph.Router{{Name: "a@file", EntryPoints: []string{"web", "websecure"}, Service: "svc@file"}},
		EntryPoints: []graph.EntryPoint{
			{Name: "web", Address: ":80", RedirectTo: "websecure"},
			{Name: "websecure", Address: ":443", Middlewares: []string{"lan-allow@file", "crowdsec"}},
		},
	}

	got := mustBuildRouting(t, routing)

	web := findNode(t, got, graph.NodeID{Kind: graph.KindEntryPoint, Name: "web"})
	if web.Address != ":80" || web.RedirectTo != "websecure" || len(web.Middlewares) != 0 {
		t.Errorf("web = %+v, want address :80, redirect to websecure, no middlewares", web)
	}
	websecure := findNode(t, got, graph.NodeID{Kind: graph.KindEntryPoint, Name: "websecure"})
	if websecure.Address != ":443" || !slices.Equal(websecure.Middlewares, []string{"lan-allow@file", "crowdsec"}) {
		t.Errorf("websecure = %+v, want address :443 and its middlewares as listed", websecure)
	}
}

// An entrypoint without routers is still open on its port; it must be visible.
func TestBuild_ListedEntryPointWithoutRouters_IsANodeAfterTheConnectedOnes(t *testing.T) {
	routing := graph.Routing{
		Routers:     []graph.Router{{Name: "a@file", EntryPoints: []string{"websecure"}, Service: "svc@file"}},
		EntryPoints: []graph.EntryPoint{{Name: "metrics", Address: ":8082"}, {Name: "websecure", Address: ":443"}},
	}

	got := mustBuildRouting(t, routing)

	want := []string{"router:a@file", "entrypoint:websecure", "service:svc@file", "entrypoint:metrics"}
	if ids := nodeIDs(got); !slices.Equal(ids, want) {
		t.Errorf("nodes = %v, want %v", ids, want)
	}
	if metrics := findNode(t, got, graph.NodeID{Kind: graph.KindEntryPoint, Name: "metrics"}); metrics.Address != ":8082" {
		t.Errorf("metrics = %+v, want address :8082", metrics)
	}
}

func nodeIDs(g graph.Graph) []string {
	ids := make([]string, 0, len(g.Nodes))
	for _, n := range g.Nodes {
		ids = append(ids, n.ID.String())
	}
	return ids
}

func TestBuild_InvalidEntryPoint_ReturnsInvalidEntryPointError(t *testing.T) {
	tests := map[string][]graph.EntryPoint{
		"empty name":     {{Name: "", Address: ":80"}},
		"duplicate name": {{Name: "web", Address: ":80"}, {Name: "web", Address: ":81"}},
	}
	for name, entryPoints := range tests {
		t.Run(name, func(t *testing.T) {
			_, err := graph.Build(graph.Routing{EntryPoints: entryPoints})

			if !errors.Is(err, graph.ErrInvalidEntryPoint) {
				t.Errorf("err = %v, want %v", err, graph.ErrInvalidEntryPoint)
			}
		})
	}
}
