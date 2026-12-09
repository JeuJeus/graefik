package graph_test

import (
	"slices"
	"testing"

	"github.com/JeuJeus/graefik/internal/graph"
)

func TestBuild_Middlewares_AreListedWithTypeStatusAndSourceRanges(t *testing.T) {
	sourceRanges := []string{"10.0.0.0/8"}
	routing := graph.Routing{Middlewares: []graph.Middleware{
		{Name: "lan-allow@file", Type: "ipallowlist", Status: graph.StatusEnabled, SourceRanges: sourceRanges},
		{Name: "auth@file", Type: "basicauth", Status: graph.StatusDisabled},
	}}

	got := mustBuildRouting(t, routing)
	sourceRanges[0] = "0.0.0.0/0"

	if !slices.EqualFunc(got.Middlewares, []graph.Middleware{
		{Name: "lan-allow@file", Type: "ipallowlist", Status: graph.StatusEnabled, SourceRanges: []string{"10.0.0.0/8"}},
		{Name: "auth@file", Type: "basicauth", Status: graph.StatusDisabled},
	}, middlewaresEqual) {
		t.Errorf("middlewares = %+v, want both as given, unaffected by later input changes", got.Middlewares)
	}
}

func middlewaresEqual(a, b graph.Middleware) bool {
	return a.Name == b.Name && a.Type == b.Type && a.Status == b.Status && slices.Equal(a.SourceRanges, b.SourceRanges)
}

func TestBuild_Middlewares_ListChainMembersUnaffectedByLaterInputChanges(t *testing.T) {
	members := []string{"auth@file", "strip@file"}
	routing := graph.Routing{Middlewares: []graph.Middleware{{Name: "secure@file", Type: "chain", Chain: members}}}

	got := mustBuildRouting(t, routing)
	members[0] = "changed@file"

	if len(got.Middlewares) != 1 || !slices.Equal(got.Middlewares[0].Chain, []string{"auth@file", "strip@file"}) {
		t.Errorf("middlewares = %+v, want the chain's members as given", got.Middlewares)
	}
}
