package graph_test

import (
	"slices"
	"testing"

	"github.com/samber/lo"

	"github.com/JeuJeus/graefik/internal/graph"
	"github.com/JeuJeus/graefik/internal/graph/graphtest"
)

// Traefik prepends an entrypoint's middlewares to the router's own, so one
// that both list runs twice; a path rewrite run twice changes the request.
func TestBuild_MiddlewareOfTheEntryPointRepeatedByTheRouter_IsAWarning(t *testing.T) {
	tests := []struct {
		name        string
		own         []string
		wantFinding bool
	}{
		{name: "listed again", own: []string{"strip@file"}, wantFinding: true},
		{name: "inside a chain", own: []string{"secure@file"}, wantFinding: true},
		{name: "not repeated", own: []string{"auth@file"}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			router := graphtest.OrderedRouter("app@file", "Host(`a.example`)", 10)
			router.Middlewares = slices.Concat([]string{"strip@file"}, tt.own)
			routing := graph.Routing{
				Routers:     []graph.Router{router},
				EntryPoints: []graph.EntryPoint{{Name: "web", Middlewares: []string{"strip"}}},
				Middlewares: []graph.Middleware{
					basicAuth(), {Name: "strip@file", Type: "stripprefix"},
					{Name: "secure@file", Type: "chain", Chain: []string{"auth@file", "strip@file"}},
				},
			}

			got := mustBuildRouting(t, routing)

			want := lo.Ternary(tt.wantFinding, []graph.Finding{{
				Level: graph.LevelWarning, Router: "app@file", Node: routerNode("app@file"), Hosts: graph.Hosts{Names: []string{"a.example"}},
				Check: graph.CheckRunsTwice, Title: "Middleware runs twice", Detail: "on the entrypoint and the router: strip@file",
			}}, nil)
			routerFindings := lo.Filter(got.Findings, func(f graph.Finding, _ int) bool { return f.Node == routerNode("app@file") })
			if !slices.EqualFunc(routerFindings, want, equalFinding) {
				t.Errorf("router findings = %+v, want %+v", routerFindings, want)
			}
		})
	}
}
