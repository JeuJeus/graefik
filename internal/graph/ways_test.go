package graph_test

import (
	"slices"
	"testing"

	"github.com/JeuJeus/graefik/internal/graph"
)

// Each entrypoint a request reaches the router's service through, with what
// first stops it there: the graph's rows and gates are drawn from these.
func TestBuild_RouterWays_NameEachEntryPointAndItsGuard(t *testing.T) {
	routing := graph.Routing{
		Routers: []graph.Router{
			{Name: "open@file", EntryPoints: []string{"web", "websecure"}, Service: "app@file"},
			{Name: "guarded@file", EntryPoints: []string{"websecure"}, Middlewares: []string{"auth@file"}, Service: "app@file"},
			{Name: "parent@file", EntryPoints: []string{"web"}, Middlewares: []string{"to-https@file"}},
			{Name: "child@file", Parents: []string{"parent@file"}, Service: "app@file"},
		},
		Middlewares: []graph.Middleware{basicAuth(), {Name: "to-https@file", Type: "redirectscheme"}},
	}

	got := mustBuildRouting(t, routing)

	for router, want := range map[string][]graph.Way{
		"open@file":    {{EntryPoint: "web", Guard: graph.GuardNone}, {EntryPoint: "websecure", Guard: graph.GuardNone}},
		"guarded@file": {{EntryPoint: "websecure", Guard: graph.GuardLogin}},
		"child@file":   {{EntryPoint: "web", Guard: graph.GuardRedirect}},
		"parent@file":  nil, // no service of its own: its ways are its children's
	} {
		if ways := findNode(t, got, routerNodeID(router)).Ways; !slices.Equal(ways, want) {
			t.Errorf("ways of %s = %+v, want %+v", router, ways, want)
		}
	}
}

// Traefik's router for an entrypoint redirect matches every host at priority
// MaxInt64-1 (v3.8.1 pkg/config/static/entrypoints.go), above any user
// router: a request on that entrypoint is redirected before reaching one.
func TestBuild_RouterWays_OnAnEntryPointThatRedirectsFirst_AreRedirected(t *testing.T) {
	app := graph.Router{
		Name: "app@file", EntryPoints: []string{"web", "websecure"}, Service: "app@file",
		Status: graph.StatusEnabled, Rule: "Host(`app.example`)",
	}
	routing := withEntryPointRedirect(tracedRouting(app), "web", "websecure", "https")

	got := findNode(t, mustBuildRouting(t, routing), routerNodeID("app@file")).Ways

	want := []graph.Way{{EntryPoint: "web", Guard: graph.GuardRedirect}, {EntryPoint: "websecure", Guard: graph.GuardNone}}
	if !slices.Equal(got, want) {
		t.Errorf("ways = %+v, want %+v", got, want)
	}
}
