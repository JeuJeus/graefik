package graph_test

import (
	"slices"
	"testing"

	"github.com/samber/lo"

	"github.com/JeuJeus/graefik/internal/graph"
	"github.com/JeuJeus/graefik/internal/graph/graphtest"
)

// The first matching router wins, so a router tried before a login-protected
// one for the same host serves its requests without that login.
func TestBuild_RouterBeforeALoginProtectedOneOfItsHost_IsANote(t *testing.T) {
	tests := []struct {
		name        string
		rule        string
		priority    int64
		middlewares []string
		wantFinding bool
	}{
		{name: "open and tried first", rule: "Host(`shop.example`) && PathPrefix(`/api`)", priority: 20, wantFinding: true},
		{name: "with its own login", rule: "Host(`shop.example`) && PathPrefix(`/api`)", priority: 20, middlewares: []string{"auth@file"}},
		{name: "redirecting", rule: "Host(`shop.example`) && PathPrefix(`/api`)", priority: 20, middlewares: []string{"to-https@file"}},
		{name: "tried after it", rule: "Host(`shop.example`) && PathPrefix(`/api`)", priority: 5},
		{name: "other host", rule: "Host(`other.example`)", priority: 20},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			protected := graphtest.OrderedRouter("shop@file", "Host(`shop.example`)", 10)
			protected.Middlewares = []string{"auth@file"}
			before := graphtest.OrderedRouter("api@file", tt.rule, tt.priority)
			before.Middlewares = tt.middlewares
			routing := graph.Routing{
				Routers:     []graph.Router{protected, before},
				Middlewares: []graph.Middleware{basicAuth(), {Name: "to-https@file", Type: "redirectscheme"}},
			}

			got := mustBuildRouting(t, routing)

			want := lo.Ternary(tt.wantFinding, []graph.Finding{{
				Level: graph.LevelNote, Router: "api@file", Node: routerNode("api@file"), Hosts: graph.Hosts{Names: []string{"shop.example"}},
				Check: graph.CheckBeforeLogin, Title: "Tried before a router with login", Detail: "skips the login of: shop@file on web",
			}}, nil)
			if !slices.EqualFunc(got.Findings, want, equalFinding) {
				t.Errorf("Findings = %+v, want %+v", got.Findings, want)
			}
		})
	}
}

// Traefik's entrypoint redirect is tried before both routers: neither serves there.
func TestBuild_RouterBeforeALoginBehindAnEntryPointRedirect_IsNoNote(t *testing.T) {
	protected := graphtest.OrderedRouter("shop@file", "Host(`shop.example`)", 10)
	protected.Middlewares = []string{"auth@file"}
	before := graphtest.OrderedRouter("api@file", "Host(`shop.example`) && PathPrefix(`/api`)", 20)
	routing := graphtest.WithEntryPointRedirect(graph.Routing{
		EntryPoints: []graph.EntryPoint{{Name: "web"}, {Name: "websecure"}},
		Routers:     []graph.Router{protected, before},
		Middlewares: []graph.Middleware{basicAuth()},
	}, "web", "websecure", "https")

	got := mustBuildRouting(t, routing)

	if found := lo.Filter(got.Findings, func(f graph.Finding, _ int) bool { return f.Check == graph.CheckBeforeLogin }); len(found) > 0 {
		t.Errorf("Findings = %+v, want none of %s", found, graph.CheckBeforeLogin)
	}
}

// Only the assumed default providers.precedence puts a router of another
// provider and equal priority first; the operator may have changed it.
func TestBuild_RouterBeforeALoginByProviderPrecedence_SaysItIsAssumed(t *testing.T) {
	protected := graphtest.OrderedRouter("shop@file", "Host(`shop.example`)", 10)
	protected.Middlewares = []string{"auth@file"}
	before := graphtest.OrderedRouter("api@docker", "Host(`shop.example`) && PathPrefix(`/api`)", 10)
	before.Provider = "docker"
	routing := graph.Routing{Routers: []graph.Router{protected, before}, Middlewares: []graph.Middleware{basicAuth()}}

	got := mustBuildRouting(t, routing)

	want := []graph.Finding{{
		Level: graph.LevelNote, Router: "api@docker", Node: routerNode("api@docker"), Hosts: graph.Hosts{Names: []string{"shop.example"}},
		Check: graph.CheckBeforeLogin, Title: "Tried before a router with login",
		Detail: "skips the login of: shop@file on web (by the assumed default providers.precedence)",
	}}
	if !slices.EqualFunc(got.Findings, want, equalFinding) {
		t.Errorf("Findings = %+v, want %+v", got.Findings, want)
	}
}

// Traefik leaves the order of equal priorities from one provider undefined;
// only graefik's tie-break by name puts api before shop.
func TestBuild_RouterBeforeALoginByTieBreak_SaysTheOrderIsUndefined(t *testing.T) {
	protected := graphtest.OrderedRouter("shop@file", "Host(`shop.example`)", 10)
	protected.Middlewares = []string{"auth@file"}
	before := graphtest.OrderedRouter("api@file", "Host(`shop.example`) && PathPrefix(`/api`)", 10)
	routing := graph.Routing{Routers: []graph.Router{protected, before}, Middlewares: []graph.Middleware{basicAuth()}}

	got := mustBuildRouting(t, routing)

	want := []graph.Finding{{
		Level: graph.LevelNote, Router: "api@file", Node: routerNode("api@file"), Hosts: graph.Hosts{Names: []string{"shop.example"}},
		Check: graph.CheckBeforeLogin, Title: "Tried before a router with login",
		Detail: "skips the login of: shop@file on web (order undefined: equal priority)",
	}}
	if !slices.EqualFunc(got.Findings, want, equalFinding) {
		t.Errorf("Findings = %+v, want %+v", got.Findings, want)
	}
}
