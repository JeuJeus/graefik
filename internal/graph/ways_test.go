package graph_test

import (
	"fmt"
	"slices"
	"testing"
	"time"

	"github.com/samber/lo"

	"github.com/JeuJeus/graefik/internal/graph"
	"github.com/JeuJeus/graefik/internal/graph/graphtest"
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
	routing := graphtest.WithEntryPointRedirect(graphtest.TracedRouting(app), "web", "websecure", "https")

	got := findNode(t, mustBuildRouting(t, routing), routerNodeID("app@file")).Ways

	want := []graph.Way{{EntryPoint: "web", Guard: graph.GuardRedirect}, {EntryPoint: "websecure", Guard: graph.GuardNone}}
	if !slices.Equal(got, want) {
		t.Errorf("ways = %+v, want %+v", got, want)
	}
}

// The redirect's priority is configurable (http.redirections.entryPoint.priority):
// a router tried before it still serves on that entrypoint.
func TestBuild_RouterWays_TriedBeforeALoweredRedirect_StayServed(t *testing.T) {
	app := graph.Router{
		Name: "app@file", EntryPoints: []string{"web"}, Service: "app@file",
		Status: graph.StatusEnabled, Rule: "Host(`app.example`)", Priority: 10,
	}
	routing := graphtest.WithEntryPointRedirect(graphtest.TracedRouting(app), "web", "websecure", "https")
	routing.Routers = lo.Map(routing.Routers, func(r graph.Router, _ int) graph.Router {
		if r.Provider == "internal" {
			r.Priority = 1
		}
		return r
	})

	got := findNode(t, mustBuildRouting(t, routing), routerNodeID("app@file")).Ways

	if want := []graph.Way{{EntryPoint: "web", Guard: graph.GuardNone}}; !slices.Equal(got, want) {
		t.Errorf("ways = %+v, want %+v", got, want)
	}
}

// Traefik doesn't serve a disabled router, even one that names a service.
func TestBuild_RouterWays_OfADisabledRouter_AreNone(t *testing.T) {
	routing := graph.Routing{
		Routers: []graph.Router{{Name: "off@file", EntryPoints: []string{"web"}, Service: "app@file", Status: graph.StatusDisabled}},
	}

	got := mustBuildRouting(t, routing)

	if ways := findNode(t, got, routerNodeID("off@file")).Ways; len(ways) != 0 {
		t.Errorf("ways of a disabled router = %+v, want none", ways)
	}
}

// Traefik breaks a cycle of parents; judging a router inside one still ends.
func TestBuild_RouterInACycleOfParents_IsJudged(t *testing.T) {
	root := graph.Router{Name: "root@file", EntryPoints: []string{"web"}, Status: graph.StatusEnabled, Rule: "Host(`a.example`)"}
	first := graph.Router{Name: "first@file", Parents: []string{"root@file", "second@file"}, Status: graph.StatusEnabled, Rule: "PathPrefix(`/a`)"}
	second := graph.Router{Name: "second@file", Parents: []string{"first@file"}, Service: "app@file", Status: graph.StatusEnabled, Rule: "PathPrefix(`/a/b`)"}

	got := mustBuildRouting(t, publicRouting(root, first, second))

	want := []graph.Finding{publicWithoutLogin("second@file", graph.Hosts{Any: true})}
	if !slices.EqualFunc(got.Findings, want, equalFinding) {
		t.Errorf("Findings = %+v, want %+v", got.Findings, want)
	}
}

// Each diamond of parents doubles the paths to the routers below it, so
// judging a deep stack path by path never ends; labels can build one.
func TestBuild_StackOfParentDiamonds_IsJudgedInTime(t *testing.T) {
	const depth = 20
	routers := []graph.Router{{Name: "r0@file", EntryPoints: []string{"web"}, Status: graph.StatusEnabled, Rule: "Host(`a.example`)"}}
	for level := range depth {
		top := fmt.Sprintf("r%d@file", level)
		left, right := fmt.Sprintf("a%d@file", level), fmt.Sprintf("b%d@file", level)
		routers = append(routers,
			graph.Router{Name: left, Parents: []string{top}, Status: graph.StatusEnabled, Rule: "PathPrefix(`/`)"},
			graph.Router{Name: right, Parents: []string{top}, Status: graph.StatusEnabled, Rule: "PathPrefix(`/`)"},
			graph.Router{Name: fmt.Sprintf("r%d@file", level+1), Parents: []string{left, right}, Status: graph.StatusEnabled, Rule: "PathPrefix(`/`)"})
	}
	bottom := fmt.Sprintf("r%d@file", depth)
	routers[len(routers)-1].Service = "app@file"

	got := buildWithin(t, 10*time.Second, publicRouting(routers...))

	want := []graph.Finding{publicWithoutLogin(bottom, graph.Hosts{Names: []string{"a.example"}})}
	if !slices.EqualFunc(got.Findings, want, equalFinding) {
		t.Errorf("Findings = %+v, want %+v", got.Findings, want)
	}
}

func buildWithin(t *testing.T, limit time.Duration, routing graph.Routing) graph.Graph {
	t.Helper()
	built := make(chan lo.Tuple2[graph.Graph, error], 1)
	go func() { built <- lo.T2(graph.Build(routing)) }()
	select {
	case result := <-built:
		g, err := result.Unpack()
		if err != nil {
			t.Fatalf("Build: %v", err)
		}
		return g
	case <-time.After(limit):
		t.Fatalf("Build took longer than %v", limit)
		return graph.Graph{}
	}
}
