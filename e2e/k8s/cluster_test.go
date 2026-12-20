//go:build e2e_k8s

// Package k8s_test runs graefik against Traefik's Kubernetes providers in a
// throwaway kind cluster. Run with: go test -timeout 20m -tags e2e_k8s ./e2e/k8s/...
package k8s_test

import (
	"strings"
	"testing"
)

func TestCluster_StartsWithAReadyNode(t *testing.T) {
	cluster := startCluster(t)

	ready := cluster.kubectl(t, "get", "nodes", "-o", "jsonpath={.items[*].status.conditions[?(@.type=='Ready')].status}")

	if strings.TrimSpace(ready) != "True" {
		t.Errorf("node Ready condition = %q, want True", ready)
	}
}
