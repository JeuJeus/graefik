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
