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
// before any request reaches it. A user's own router can name it too, and
// then requests do arrive: noop@internal is a placeholder only while redirect
// routers alone use it.
func TestBuild_NoopInternalUsedByRedirectRoutersOnly_IsAPlaceholder(t *testing.T) {
	entryPoints := []graph.EntryPoint{{Name: "web", RedirectTo: "websecure"}, {Name: "websecure"}}
	redirect := graph.Router{Name: "web-to-websecure@internal", EntryPoints: []string{"web"}, Service: "noop@internal"}
	own := graph.Router{Name: "own@file", EntryPoints: []string{"websecure"}, Service: "noop@internal"}
	tests := []struct {
		name    string
		routers []graph.Router
		want    bool
	}{
		{name: "redirect router only", routers: []graph.Router{redirect}, want: true},
		{name: "a router of the user's as well", routers: []graph.Router{redirect, own}},
		{name: "a router of the user's only", routers: []graph.Router{own}},
		{name: "no router"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := mustBuildRouting(t, graph.Routing{
				Routers: tt.routers, EntryPoints: entryPoints, Services: []graph.Service{{Name: "noop@internal"}},
			})

			node := findNode(t, got, graph.NodeID{Kind: graph.KindService, Name: "noop@internal"})
			if node.Placeholder != tt.want {
				t.Errorf("placeholder = %t, want %t", node.Placeholder, tt.want)
			}
		})
	}
}

// Other services of Traefik's own do receive requests, redirected or not.
func TestBuild_AnotherServiceOfARedirectRouter_IsNoPlaceholder(t *testing.T) {
	got := mustBuildRouting(t, graph.Routing{
		Routers:     []graph.Router{{Name: "web-to-websecure@internal", EntryPoints: []string{"web"}, Service: "api@internal"}},
		EntryPoints: []graph.EntryPoint{{Name: "web", RedirectTo: "websecure"}},
	})

	if findNode(t, got, graph.NodeID{Kind: graph.KindService, Name: "api@internal"}).Placeholder {
		t.Error("api@internal is marked as a placeholder")
	}
}
