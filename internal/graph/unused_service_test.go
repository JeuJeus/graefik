package graph_test

import (
	"maps"
	"slices"
	"testing"

	"github.com/samber/lo"

	"github.com/JeuJeus/graefik/internal/graph"
	"github.com/JeuJeus/graefik/internal/graph/graphtest"
)

// Housekeeping: a service no router hands requests to serves nothing.
// Traefik's own services can't be removed, so they're left out.
func TestBuild_ServiceNoRouterUses_IsANote(t *testing.T) {
	routing := graph.Routing{
		Routers:  []graph.Router{graphtest.OrderedRouter("app@file", "Host(`a.example`)", 10)},
		Services: []graph.Service{{Name: "app@file"}, {Name: "unused@file"}, {Name: "api@internal"}},
	}

	got := mustBuildRouting(t, routing)

	want := []graph.Finding{{
		Level: graph.LevelNote, Node: graph.NodeID{Kind: graph.KindService, Name: "unused@file"},
		Check: graph.CheckUnusedService, Title: "Service used by no router",
	}}
	if !slices.EqualFunc(got.Findings, want, equalFinding) {
		t.Errorf("Findings = %+v, want %+v", got.Findings, want)
	}
}

// Traefik's Docker provider creates a default service for a container that
// defines none, so an unused @docker service is rarely the user's doing.
func TestBuild_UnusedDockerService_ExplainsTheDefaultService(t *testing.T) {
	const explanation = "Traefik's Docker provider creates a default service for a labelled container " +
		"that defines no service of its own. Under Compose it is named <service>-<project>, so your " +
		"configuration never mentions it. It goes unused when the container's routers name another " +
		"service, such as api@internal. If this is that default, it is harmless."
	routing := graph.Routing{Services: []graph.Service{
		{Name: "traefik-traefik@docker"}, {Name: "app@swarm"}, {Name: "app@file"},
	}}

	got := mustBuildRouting(t, routing)

	want := map[string]string{"traefik-traefik@docker": explanation, "app@swarm": "", "app@file": ""}
	details := lo.SliceToMap(got.Findings, func(f graph.Finding) (string, string) { return f.Node.Name, f.Detail })
	if !maps.Equal(details, want) {
		t.Errorf("details = %v, want %v", details, want)
	}
}
