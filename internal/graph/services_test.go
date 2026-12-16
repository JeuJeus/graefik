package graph_test

import (
	"slices"
	"testing"

	"github.com/JeuJeus/graefik/internal/graph"
)

func TestBuild_ListedServices_CarryServersAndStatusAndUnusedOnesAreNodes(t *testing.T) {
	servers := []string{"http://10.0.0.5:8080"}
	routing := graph.Routing{
		Routers: []graph.Router{{Name: "a@file", EntryPoints: []string{"websecure"}, Service: "app@file"}},
		Services: []graph.Service{
			{Name: "unused@file", Servers: []string{"http://10.0.0.9:80"}, Status: graph.StatusEnabled},
			{Name: "app@file", Servers: servers, Status: graph.StatusWarning},
		},
	}

	got := mustBuildRouting(t, routing)
	servers[0] = "changed"

	want := []string{"router:a@file", "entrypoint:websecure", "service:app@file", "service:unused@file"}
	if ids := nodeIDs(got); !slices.Equal(ids, want) {
		t.Errorf("nodes = %v, want %v", ids, want)
	}
	app := findNode(t, got, graph.NodeID{Kind: graph.KindService, Name: "app@file"})
	if app.Status != graph.StatusWarning || !slices.Equal(app.Servers, []string{"http://10.0.0.5:8080"}) {
		t.Errorf("app = %+v, want status warning and its server, unaffected by later input changes", app)
	}
}

// Traefik's entrypoint redirects name noop@internal, but the redirect answers
// before any request reaches it. Other internal services do receive requests.
func TestBuild_NoopInternal_AndOnlyIt_IsAPlaceholder(t *testing.T) {
	tests := []struct {
		name    string
		routing graph.Routing
	}{
		{name: "listed", routing: graph.Routing{Services: []graph.Service{{Name: "noop@internal"}, {Name: "api@internal"}, {Name: "noop@file"}}}},
		{name: "only named by a router", routing: graph.Routing{Routers: []graph.Router{
			{Name: "a@internal", Service: "noop@internal"},
			{Name: "b@internal", Service: "api@internal"},
			{Name: "c@file", Service: "noop@file"},
		}}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := mustBuildRouting(t, tt.routing)

			for name, want := range map[string]bool{"noop@internal": true, "api@internal": false, "noop@file": false} {
				if node := findNode(t, got, graph.NodeID{Kind: graph.KindService, Name: name}); node.Placeholder != want {
					t.Errorf("%s placeholder = %t, want %t", name, node.Placeholder, want)
				}
			}
		})
	}
}
