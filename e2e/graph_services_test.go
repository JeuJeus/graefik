//go:build e2e

package e2e_test

import (
	"slices"
	"testing"

	"github.com/samber/lo"
)

func checkServices(g graphJSON) func(*testing.T) {
	return func(t *testing.T) {
		for id, servers := range map[string][]string{
			"service:delorean@file":   {"http://127.0.0.1:9"},
			"service:hoverboard@file": {"http://127.0.0.1:9"}, // credentials stripped
		} {
			if got := node(t, g, id).Servers; !slices.Equal(got, servers) {
				t.Errorf("%s servers = %v, want %v", id, got, servers)
			}
		}
	}
}

func checkPlaceholder(g graphJSON) func(*testing.T) {
	return func(t *testing.T) {
		marked := lo.FilterMap(g.Nodes, func(n nodeJSON, _ int) (string, bool) { return n.ID, n.Placeholder })
		if want := []string{"service:noop@internal"}; !slices.Equal(marked, want) {
			t.Errorf("placeholders = %v, want %v", marked, want)
		}
	}
}
