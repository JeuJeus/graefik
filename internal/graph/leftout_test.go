package graph_test

import (
	"testing"

	"github.com/JeuJeus/graefik/internal/graph"
)

func TestLeftOut_TraefikLeavesOutDisabledRootsAndChildrenNotFullyEnabled(t *testing.T) {
	tests := []struct {
		status              graph.Status
		wantRoot, wantChild bool
	}{
		{status: graph.StatusEnabled, wantRoot: false, wantChild: false},
		{status: graph.StatusWarning, wantRoot: false, wantChild: true},
		{status: graph.StatusDisabled, wantRoot: true, wantChild: true},
		{status: graph.StatusUnknown, wantRoot: false, wantChild: true},
		{status: "", wantRoot: false, wantChild: false}, // no Traefik status: only tests build such routers
	}
	for _, tt := range tests {
		t.Run(string(tt.status), func(t *testing.T) {
			if got := graph.IsLeftOutAsRoot(tt.status); got != tt.wantRoot {
				t.Errorf("IsLeftOutAsRoot(%q) = %v, want %v", tt.status, got, tt.wantRoot)
			}
			if got := graph.IsLeftOutAsChild(tt.status); got != tt.wantChild {
				t.Errorf("IsLeftOutAsChild(%q) = %v, want %v", tt.status, got, tt.wantChild)
			}
		})
	}
}
