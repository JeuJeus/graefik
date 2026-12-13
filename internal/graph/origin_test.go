package graph_test

import (
	"testing"

	"github.com/JeuJeus/graefik/internal/graph"
)

func TestBuild_RouterBehindEntryPointWithMiddlewares_CountsThePrependedOnes(t *testing.T) {
	routing := graph.Routing{
		Routers: []graph.Router{{
			Name: "app@file", Provider: "file", EntryPoints: []string{"websecure"},
			Middlewares: []string{"lan-allow@file", "crowdsec@file", "auth@file"}, Service: "app@file",
		}},
		EntryPoints: []graph.EntryPoint{{Name: "websecure", Middlewares: []string{"lan-allow@file", "crowdsec@file"}}},
	}

	got := mustBuildRouting(t, routing)

	assertEntryPointMiddlewares(t, got, "app@file", 2)
}

// Traefik qualifies an entrypoint's unqualified middlewares with the provider
// of each router it prepends them to.
func TestBuild_UnqualifiedEntryPointMiddleware_MatchesWithTheRoutersProvider(t *testing.T) {
	routing := graph.Routing{
		Routers: []graph.Router{{
			Name: "app@docker", Provider: "docker", EntryPoints: []string{"public"},
			Middlewares: []string{"crowdsec@docker", "auth@docker"}, Service: "app@docker",
		}},
		EntryPoints: []graph.EntryPoint{{Name: "public", Middlewares: []string{"crowdsec"}}},
	}

	got := mustBuildRouting(t, routing)

	assertEntryPointMiddlewares(t, got, "app@docker", 1)
}

// The router's own copy of an entrypoint middleware stays the router's, so a
// duplicate (applied twice) remains visible.
func TestBuild_RouterRepeatingAnEntryPointMiddleware_CountsOnlyThePrependedCopy(t *testing.T) {
	routing := graph.Routing{
		Routers: []graph.Router{{
			Name: "app@file", Provider: "file", EntryPoints: []string{"public"},
			Middlewares: []string{"crowdsec@file", "crowdsec@file"}, Service: "app@file",
		}},
		EntryPoints: []graph.EntryPoint{{Name: "public", Middlewares: []string{"crowdsec@file"}}},
	}

	got := mustBuildRouting(t, routing)

	assertEntryPointMiddlewares(t, got, "app@file", 1)
}

// Traefik splits a router into one copy per entrypoint with middlewares, so a
// router still on several entrypoints got nothing prepended: an equal
// middleware at the front of its chain is its own.
func TestBuild_RouterOnSeveralEntryPoints_CountsNone(t *testing.T) {
	routing := graph.Routing{
		Routers: []graph.Router{{
			Name: "app@file", Provider: "file", EntryPoints: []string{"websecure", "web"},
			Middlewares: []string{"lan-allow@file"}, Service: "app@file",
		}},
		EntryPoints: []graph.EntryPoint{{Name: "websecure", Middlewares: []string{"lan-allow@file"}}, {Name: "web"}},
	}

	got := mustBuildRouting(t, routing)

	assertEntryPointMiddlewares(t, got, "app@file", 0)
}

// A chain that doesn't start with the entrypoint's middlewares means the data
// contradicts how Traefik builds chains: claim nothing came from the entrypoint.
func TestBuild_ChainNotStartingWithEntryPointMiddlewares_CountsNone(t *testing.T) {
	routing := graph.Routing{
		Routers: []graph.Router{{
			Name: "app@file", Provider: "file", EntryPoints: []string{"websecure"},
			Middlewares: []string{"auth@file", "lan-allow@file"}, Service: "app@file",
		}},
		EntryPoints: []graph.EntryPoint{{Name: "websecure", Middlewares: []string{"lan-allow@file"}}},
	}

	got := mustBuildRouting(t, routing)

	assertEntryPointMiddlewares(t, got, "app@file", 0)
}

func assertEntryPointMiddlewares(t *testing.T, g graph.Graph, router string, want int) {
	t.Helper()
	id := graph.NodeID{Kind: graph.KindRouter, Name: router}
	if got := findNode(t, g, id).EntryPointMiddlewares; got != want {
		t.Errorf("entrypoint middlewares of %v = %d, want %d", id, got, want)
	}
}
