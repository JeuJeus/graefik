package graph_test

import (
	"reflect"
	"slices"
	"testing"

	"github.com/JeuJeus/graefik/internal/graph"
)

func TestBuild_RouterStatus_IsAFinding(t *testing.T) {
	tests := []struct {
		name   string
		status graph.Status
		errors []string
		want   []graph.Finding
	}{
		{
			name:   "disabled router is an error",
			status: graph.StatusDisabled,
			errors: []string{`the service "missing@file" does not exist`, "second"},
			want: []graph.Finding{{
				Level:  graph.LevelError,
				Router: "app@file",
				Hosts:  graph.Hosts{Names: []string{"a.example"}},
				Title:  "Router disabled",
				Detail: `the service "missing@file" does not exist; second`,
			}},
		},
		{
			name:   "router with warnings is a warning",
			status: graph.StatusWarning,
			errors: []string{"some warning"},
			want: []graph.Finding{{
				Level:  graph.LevelWarning,
				Router: "app@file",
				Hosts:  graph.Hosts{Names: []string{"a.example"}},
				Title:  "Router has warnings",
				Detail: "some warning",
			}},
		},
		{
			name:   "router with an unknown status is a warning",
			status: graph.StatusUnknown,
			want: []graph.Finding{{
				Level:  graph.LevelWarning,
				Router: "app@file",
				Hosts:  graph.Hosts{Names: []string{"a.example"}},
				Title:  "Router status unknown",
			}},
		},
		{
			name:   "enabled router is no finding",
			status: graph.StatusEnabled,
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			router := orderedRouter("app@file", "Host(`a.example`)", 10)
			router.Status, router.Errors = tt.status, tt.errors

			got := mustBuildRouting(t, graph.Routing{Routers: []graph.Router{router}})

			if !slices.EqualFunc(got.Findings, tt.want, equalFinding) {
				t.Errorf("Findings = %+v, want %+v", got.Findings, tt.want)
			}
		})
	}
}

// Router findings are about routers; a service's status is not one of them.
func TestBuild_DisabledService_IsNoRouterFinding(t *testing.T) {
	routing := graph.Routing{Services: []graph.Service{{Name: "app@file", Status: graph.StatusDisabled}}}

	got := mustBuildRouting(t, routing)

	if len(got.Findings) != 0 {
		t.Errorf("Findings = %+v, want none", got.Findings)
	}
}

func equalFinding(a, b graph.Finding) bool {
	return reflect.DeepEqual(a, b)
}
