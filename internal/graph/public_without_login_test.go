package graph_test

import (
	"slices"
	"testing"

	"github.com/samber/lo"

	"github.com/JeuJeus/graefik/internal/graph"
	"github.com/JeuJeus/graefik/internal/graph/graphtest"
)

// A public router without login may be meant to be open, so it's only a note.
func TestBuild_PublicRouterWithoutLogin_IsANote(t *testing.T) {
	tests := []struct {
		name        string
		middlewares []string
		listed      []graph.Middleware
		want        bool
	}{
		{name: "no middlewares", want: true},
		{name: "login on the router", middlewares: []string{"auth@file"}, listed: []graph.Middleware{basicAuth()}},
		{
			name: "login inside a chain", middlewares: []string{"secure@file"},
			listed: []graph.Middleware{{Name: "secure@file", Type: "chain", Chain: []string{"auth@file"}}, basicAuth()},
		},
		{
			name: "redirect before any login", middlewares: []string{"to-https@file", "auth@file"},
			listed: []graph.Middleware{{Name: "to-https@file", Type: "redirectscheme"}, basicAuth()},
		},
		{
			name: "redirect without login", middlewares: []string{"to-https@file"},
			listed: []graph.Middleware{{Name: "to-https@file", Type: "redirectscheme"}},
		},
		{
			name: "login before a redirect", middlewares: []string{"auth@file", "to-https@file"},
			listed: []graph.Middleware{basicAuth(), {Name: "to-https@file", Type: "redirectscheme"}},
		},
		{
			name: "other middlewares only", middlewares: []string{"headers@file", "missing@file"},
			listed: []graph.Middleware{{Name: "headers@file", Type: "headers"}}, want: true,
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			router := graphtest.OrderedRouter("app@file", "Host(`a.example`)", 10)
			router.Middlewares = tt.middlewares
			routing := publicRouting(router)
			routing.Middlewares = tt.listed

			got := mustBuildRouting(t, routing)

			want := lo.Ternary(tt.want, []graph.Finding{publicWithoutLogin("app@file", graph.Hosts{Names: []string{"a.example"}})}, nil)
			if !slices.EqualFunc(got.Findings, want, equalFinding) {
				t.Errorf("Findings = %+v, want %+v", got.Findings, want)
			}
		})
	}
}

// A child serves through its parents, whose middlewares run before its own;
// a parent without a service serves nothing itself.
func TestBuild_ChildRouter_IsJudgedThroughItsParents(t *testing.T) {
	tests := []struct {
		name                  string
		parentAuth, childAuth []string
		wantChildWithoutLogin bool
	}{
		{name: "neither has login", wantChildWithoutLogin: true},
		{name: "parent has login", parentAuth: []string{"auth@file"}},
		{name: "child has login", childAuth: []string{"auth@file"}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			parent := graph.Router{
				Name: "api@file", EntryPoints: []string{"web"}, Status: graph.StatusEnabled,
				Rule: "Host(`a.example`)", Middlewares: tt.parentAuth,
			}
			child := graph.Router{
				Name: "api-v1@file", Parents: []string{"api@file"}, Service: "app@file",
				Status: graph.StatusEnabled, Rule: "PathPrefix(`/v1`)", Middlewares: tt.childAuth,
			}
			routing := publicRouting(parent, child)
			routing.Middlewares = []graph.Middleware{basicAuth()}

			got := mustBuildRouting(t, routing)

			// The child is reached only through its parent: the parent's host.
			reached := graph.Hosts{Names: []string{"a.example"}}
			want := lo.Ternary(tt.wantChildWithoutLogin, []graph.Finding{publicWithoutLogin("api-v1@file", reached)}, nil)
			if !slices.EqualFunc(got.Findings, want, equalFinding) {
				t.Errorf("Findings = %+v, want %+v", got.Findings, want)
			}
		})
	}
}
