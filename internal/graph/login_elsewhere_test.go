package graph_test

import (
	"slices"
	"testing"

	"github.com/samber/lo"

	"github.com/JeuJeus/graefik/internal/graph"
	"github.com/JeuJeus/graefik/internal/graph/graphtest"
)

// Routers with the same rule serve the same requests; a login on one
// entrypoint is bypassed through another without it.
func TestBuild_SameRuleWithLoginOnAnotherEntryPointOnly_IsANote(t *testing.T) {
	tests := []struct {
		name        string
		secureAuth  []string
		plainAuth   []string
		wantFinding bool
	}{
		{name: "login on websecure only", secureAuth: []string{"auth@file"}, wantFinding: true},
		{name: "login on both", secureAuth: []string{"auth@file"}, plainAuth: []string{"auth@file"}},
		{name: "login on neither"},
		{name: "plain one redirects", secureAuth: []string{"auth@file"}, plainAuth: []string{"to-https@file"}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			plain := graphtest.OrderedRouter("shop@file", "Host(`shop.example`)", 10)
			plain.Middlewares = tt.plainAuth
			secure := graphtest.OrderedRouter("websecure-shop@file", "Host(`shop.example`)", 10)
			secure.EntryPoints, secure.Middlewares = []string{"websecure"}, tt.secureAuth
			routing := graph.Routing{
				Routers:     []graph.Router{plain, secure},
				Middlewares: []graph.Middleware{basicAuth(), {Name: "to-https@file", Type: "redirectscheme"}},
			}

			got := mustBuildRouting(t, routing)

			want := lo.Ternary(tt.wantFinding, []graph.Finding{{
				Level: graph.LevelNote, Router: "shop@file", Node: routerNode("shop@file"), Hosts: graph.Hosts{Names: []string{"shop.example"}},
				Check: graph.CheckLoginElsewhere, Title: "Login on other entrypoints only", Detail: "login on: websecure; none on: web",
			}}, nil)
			if !slices.EqualFunc(got.Findings, want, equalFinding) {
				t.Errorf("Findings = %+v, want %+v", got.Findings, want)
			}
		})
	}
}
