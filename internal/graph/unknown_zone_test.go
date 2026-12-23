package graph_test

import (
	"slices"
	"testing"

	"github.com/samber/lo"

	"github.com/JeuJeus/graefik/internal/graph"
	"github.com/JeuJeus/graefik/internal/graph/graphtest"
)

// graefik can't tell whether an entrypoint of unknown zone is internet-facing,
// so one that serves without login asks the operator to declare it.
func TestBuild_UnknownZoneEntryPointServingWithoutLogin_IsANote(t *testing.T) {
	tests := []struct {
		name        string
		entryPoint  graph.EntryPoint
		public      []string
		middlewares []string
		wantFinding bool
	}{
		{name: "unknown zone, no login", entryPoint: graph.EntryPoint{Name: "web"}, wantFinding: true},
		{name: "unknown zone, login", entryPoint: graph.EntryPoint{Name: "web"}, middlewares: []string{"auth@file"}},
		{name: "public zone", entryPoint: graph.EntryPoint{Name: "web"}, public: []string{"web"}},
		{name: "lan zone", entryPoint: graph.EntryPoint{Name: "web", Middlewares: []string{"lan@file"}}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			router := graphtest.OrderedRouter("app@file", "Host(`a.example`)", 10)
			router.Middlewares = tt.middlewares
			routing := graph.Routing{
				Routers: []graph.Router{router}, EntryPoints: []graph.EntryPoint{tt.entryPoint}, PublicEntryPoints: tt.public,
				Middlewares: []graph.Middleware{basicAuth(), {Name: "lan@file", Type: "ipallowlist", SourceRanges: []string{"10.0.0.0/8"}}},
			}

			got := mustBuildRouting(t, routing)

			entryPointFindings := lo.Filter(got.Findings, func(f graph.Finding, _ int) bool { return f.Node.Kind == graph.KindEntryPoint })
			want := lo.Ternary(tt.wantFinding, []graph.Finding{{
				Level: graph.LevelNote, Node: graph.NodeID{Kind: graph.KindEntryPoint, Name: "web"},
				Check: graph.CheckUnknownZone, Title: "Unknown zone, serves without login", Detail: "routers without login: app@file",
			}}, nil)
			if !slices.EqualFunc(entryPointFindings, want, equalFinding) {
				t.Errorf("entrypoint findings = %+v, want %+v", entryPointFindings, want)
			}
		})
	}
}
