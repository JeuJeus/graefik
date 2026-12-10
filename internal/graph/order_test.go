package graph_test

import (
	"slices"
	"testing"

	"github.com/JeuJeus/graefik/internal/graph"
	"github.com/JeuJeus/graefik/internal/graph/graphtest"
)

func TestBuild_RoutersOnOneEntryPoint_AreOrderedByPriorityHighestFirst(t *testing.T) {
	routing := graph.Routing{Routers: []graph.Router{
		graphtest.OrderedRouter("low@file", "Host(`a.example`)", 10),
		graphtest.OrderedRouter("high@file", "Host(`b.example`)", 30),
		graphtest.OrderedRouter("middle@file", "Host(`c.example`)", 20),
	}}

	got := mustBuildRouting(t, routing)

	assertRouterOrders(t, got, []graph.RouterOrder{{
		EntryPoint: "web",
		Routers:    []string{"high@file", "middle@file", "low@file"},
	}})
}

// Traefik builds one handler per entrypoint for TLS routers and one for the
// rest, so the two never compete for a request.
func TestBuild_TLSAndPlainRoutersOnOneEntryPoint_AreOrderedSeparately(t *testing.T) {
	secure := graphtest.OrderedRouter("secure@file", "Host(`a.example`)", 30)
	secure.TLS = true
	routing := graph.Routing{Routers: []graph.Router{
		secure,
		graphtest.OrderedRouter("plain@file", "Host(`a.example`)", 10),
	}}

	got := mustBuildRouting(t, routing)

	assertRouterOrders(t, got, []graph.RouterOrder{
		{EntryPoint: "web", Routers: []string{"plain@file"}},
		{EntryPoint: "web", TLS: true, Routers: []string{"secure@file"}},
	})
}

func TestBuild_RouterOnSeveralEntryPoints_IsInTheOrderOfEach(t *testing.T) {
	shared := graphtest.OrderedRouter("shared@file", "Host(`a.example`)", 10)
	shared.EntryPoints = []string{"websecure", "public"}

	got := mustBuildRouting(t, graph.Routing{Routers: []graph.Router{shared}})

	assertRouterOrders(t, got, []graph.RouterOrder{
		{EntryPoint: "public", Routers: []string{"shared@file"}},
		{EntryPoint: "websecure", Routers: []string{"shared@file"}},
	})
}

// Traefik never adds a disabled router to an entrypoint's handler.
func TestBuild_DisabledRouter_IsInNoOrder(t *testing.T) {
	disabled := graphtest.OrderedRouter("broken@file", "Host(`a.example`)", 30)
	disabled.Status = graph.StatusDisabled
	routing := graph.Routing{Routers: []graph.Router{disabled, graphtest.OrderedRouter("app@file", "Host(`b.example`)", 10)}}

	got := mustBuildRouting(t, routing)

	assertRouterOrders(t, got, []graph.RouterOrder{{EntryPoint: "web", Routers: []string{"app@file"}}})
}

// Child routers compete inside their parent's handler, not the entrypoint's.
func TestBuild_ChildRouter_IsNotInItsEntryPointsOrder(t *testing.T) {
	parent := graphtest.OrderedRouter("parent@file", "Host(`a.example`)", 10)
	parent.Service = ""
	child := graphtest.OrderedRouter("child@file", "PathPrefix(`/api`)", 30)
	child.Parents = []string{"parent@file"}

	got := mustBuildRouting(t, graph.Routing{Routers: []graph.Router{parent, child}})

	assertRouterOrders(t, got, []graph.RouterOrder{{EntryPoint: "web", Routers: []string{"parent@file"}}})
}

// Traefik builds one muxer per parent for its children, sorted like an
// entrypoint's, and leaves out every child with errors: disabled ones and
// those Traefik only warned about (router.go, buildChildRoutersMuxer).
func TestBuild_ChildRouters_AreOrderedInsideTheirParentByPriority(t *testing.T) {
	parent := graphtest.OrderedRouter("parent@file", "Host(`a.example`)", 10)
	parent.Service = ""
	low, high, disabled, warned := childOf("low@file", 10), childOf("high@file", 30),
		childOf("disabled@file", 40), childOf("warned@file", 50)
	disabled.Status, warned.Status = graph.StatusDisabled, graph.StatusWarning

	got := mustBuildRouting(t, graph.Routing{Routers: []graph.Router{parent, low, high, disabled, warned}})

	want := []graph.ChildOrder{{Parent: "parent@file", Routers: []string{"high@file", "low@file"}}}
	if !slices.EqualFunc(got.ChildOrders, want, equalChildOrder) {
		t.Errorf("ChildOrders = %+v, want %+v", got.ChildOrders, want)
	}
}

// Traefik's default providers.precedence lists docker before file; providers
// it doesn't list, like internal, come last.
func TestBuild_EqualPriorityFromDifferentProviders_IsOrderedByProviderPrecedence(t *testing.T) {
	fromDocker := graphtest.OrderedRouter("z@docker", "Host(`a.example`)", 17)
	fromDocker.Provider = "docker"
	fromInternal := graphtest.OrderedRouter("a@internal", "Host(`a.example`)", 17)
	fromInternal.Provider = "internal"
	routing := graph.Routing{Routers: []graph.Router{
		fromInternal, graphtest.OrderedRouter("m@file", "Host(`a.example`)", 17), fromDocker,
	}}

	got := mustBuildRouting(t, routing)

	assertRouterOrders(t, got, []graph.RouterOrder{{
		EntryPoint: "web",
		Routers:    []string{"z@docker", "m@file", "a@internal"},
		PrecedenceTies: []graph.Tie{
			{First: "z@docker", Second: "m@file"},
			{First: "z@docker", Second: "a@internal"},
			{First: "m@file", Second: "a@internal"},
		},
	}})
}

// Provider precedence decides these, but only by the assumed default, so the
// pairs are listed apart from the undefined ones.
func TestBuild_EqualPriorityFromDifferentProvidersOnTheSameHost_IsDecidedByPrecedence(t *testing.T) {
	fromDocker := graphtest.OrderedRouter("app@docker", "Host(`a.example`) && Path(`/x`)", 30)
	fromDocker.Provider = "docker"
	routing := graph.Routing{Routers: []graph.Router{
		fromDocker,
		graphtest.OrderedRouter("app@file", "Host(`a.example`) && Path(`/y`)", 30),
		graphtest.OrderedRouter("other@file", "Host(`b.example`) && Path(`/y`)", 30),
	}}

	got := mustBuildRouting(t, routing)

	assertRouterOrders(t, got, []graph.RouterOrder{{
		EntryPoint:     "web",
		Routers:        []string{"app@docker", "app@file", "other@file"},
		PrecedenceTies: []graph.Tie{{First: "app@docker", Second: "app@file"}},
	}})
}

// Providers the precedence doesn't list share the last place: their order is
// as undefined as within one provider.
func TestBuild_EqualPriorityFromTwoUnlistedProviders_IsATie(t *testing.T) {
	fromInternal := graphtest.OrderedRouter("a@internal", "Host(`a.example`)", 30)
	fromInternal.Provider = "internal"
	fromPlugin := graphtest.OrderedRouter("b@myplugin", "Host(`a.example`)", 30)
	fromPlugin.Provider = "myplugin"

	got := mustBuildRouting(t, graph.Routing{Routers: []graph.Router{fromPlugin, fromInternal}})

	assertRouterOrders(t, got, []graph.RouterOrder{{
		EntryPoint: "web",
		Routers:    []string{"a@internal", "b@myplugin"},
		Ties:       []graph.Tie{{First: "a@internal", Second: "b@myplugin"}},
	}})
}

// Traefik's own order is undefined here; by name keeps the graph stable.
func TestBuild_EqualPriorityAndProvider_IsOrderedByName(t *testing.T) {
	routing := graph.Routing{Routers: []graph.Router{
		graphtest.OrderedRouter("b@file", "Host(`b.example`)", 17),
		graphtest.OrderedRouter("a@file", "Host(`a.example`)", 17),
	}}

	got := mustBuildRouting(t, routing)

	assertRouterOrders(t, got, []graph.RouterOrder{{EntryPoint: "web", Routers: []string{"a@file", "b@file"}}})
}

// Default priorities are rule lengths, so equal priorities are common; only
// routers that can match the same request really compete.
func TestBuild_EqualPriorityAndProviderOnTheSameHost_AreATie(t *testing.T) {
	routing := graph.Routing{Routers: []graph.Router{
		graphtest.OrderedRouter("api@file", "Host(`a.example`) && Path(`/x`)", 30),
		graphtest.OrderedRouter("web@file", "Host(`a.example`) && Path(`/y`)", 30),
		graphtest.OrderedRouter("other@file", "Host(`b.example`) && Path(`/y`)", 30),
	}}

	got := mustBuildRouting(t, routing)

	assertRouterOrders(t, got, []graph.RouterOrder{{
		EntryPoint: "web",
		Routers:    []string{"api@file", "other@file", "web@file"},
		Ties:       []graph.Tie{{First: "api@file", Second: "web@file"}},
	}})
}

// Overlap is not worked out for patterns and wildcards: flagging a tie that
// can't happen is safer than hiding one that can.
func TestBuild_EqualPriorityWhereHostsMayOverlap_IsATie(t *testing.T) {
	unreadable := graphtest.OrderedRouter("other@file", "PathPrefix(`/`)", 50)
	unreadable.RuleSyntax = "v2"
	for name, other := range map[string]graph.Router{
		"any host":      graphtest.OrderedRouter("other@file", "PathPrefix(`/`)", 50),
		"host pattern":  graphtest.OrderedRouter("other@file", "HostRegexp(`^b\\..+$`)", 50),
		"wildcard host": graphtest.OrderedRouter("other@file", "Host(`*.example`)", 50),
		"unread rule":   unreadable,
	} {
		t.Run(name, func(t *testing.T) {
			routing := graph.Routing{Routers: []graph.Router{graphtest.OrderedRouter("app@file", "Host(`a.example`)", 50), other}}

			got := mustBuildRouting(t, routing)

			assertRouterOrders(t, got, []graph.RouterOrder{{
				EntryPoint: "web",
				Routers:    []string{"app@file", "other@file"},
				Ties:       []graph.Tie{{First: "app@file", Second: "other@file"}},
			}})
		})
	}
}

func assertRouterOrders(t *testing.T, g graph.Graph, want []graph.RouterOrder) {
	t.Helper()
	if !slices.EqualFunc(g.RouterOrders, want, equalRouterOrder) {
		t.Errorf("RouterOrders = %+v, want %+v", g.RouterOrders, want)
	}
}

func equalRouterOrder(a, b graph.RouterOrder) bool {
	return a.EntryPoint == b.EntryPoint && a.TLS == b.TLS &&
		slices.Equal(a.Routers, b.Routers) && slices.Equal(a.Ties, b.Ties) &&
		slices.Equal(a.PrecedenceTies, b.PrecedenceTies)
}

// childOf is a child of parent@file.
func childOf(name string, priority int64) graph.Router {
	child := graphtest.OrderedRouter(name, "PathPrefix(`/"+name+"`)", priority)
	child.EntryPoints, child.Parents = nil, []string{"parent@file"}
	return child
}

func equalChildOrder(a, b graph.ChildOrder) bool {
	return a.Parent == b.Parent && slices.Equal(a.Routers, b.Routers) && slices.Equal(a.Ties, b.Ties) &&
		slices.Equal(a.PrecedenceTies, b.PrecedenceTies)
}
