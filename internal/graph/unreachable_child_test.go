package graph_test

import (
	"slices"
	"testing"

	"github.com/samber/lo"

	"github.com/JeuJeus/graefik/internal/graph"
)

// Traefik matches a child only after its parent: a child naming hosts its
// parent never passes is never reached. An unread rule is no such case.
func TestBuild_ChildRouterNoRequestReaches_IsAWarning(t *testing.T) {
	tests := map[string]struct {
		childRule string
		want      bool
	}{
		"hosts that never meet":    {"Host(`b.example`)", true},
		"a host the parent passes": {"Host(`a.example`)", false},
		"an unread rule":           {"Hots(`b.example`)", false},
	}
	for name, test := range tests {
		t.Run(name, func(t *testing.T) {
			parent := graph.Router{Name: "api@file", EntryPoints: []string{"web"}, Status: graph.StatusEnabled, Rule: "Host(`a.example`)"}
			child := graph.Router{
				Name: "api-v1@file", Parents: []string{"api@file"}, Service: "app@file",
				Status: graph.StatusEnabled, Rule: test.childRule, Middlewares: []string{"auth@file"},
			}
			routing := graph.Routing{Routers: []graph.Router{parent, child}, Middlewares: []graph.Middleware{basicAuth()}}

			got := mustBuildRouting(t, routing)

			want := lo.Ternary(test.want, []graph.Finding{{
				Level: graph.LevelWarning, Router: "api-v1@file", Node: routerNode("api-v1@file"),
				Check: graph.CheckUnreachableChild, Title: "Child router no request reaches",
				Detail: "its hosts: b.example; its parents pass: a.example",
			}}, nil)
			if !slices.EqualFunc(got.Findings, want, equalFinding) {
				t.Errorf("Findings = %+v, want %+v", got.Findings, want)
			}
		})
	}
}
