//go:build e2e

package e2e_test

import (
	"fmt"
	"os"
	"slices"
	"strings"
	"testing"

	"github.com/samber/lo"
)

// Traefik's Docker provider adds a default service for a container that
// defines none; it goes unused when the container's router names another.
func TestDocker_UnusedDefaultServiceIsExplained(t *testing.T) {
	project := fmt.Sprintf("trg-e2e-docker-%d", os.Getpid())
	compose := startStack(t, project, "compose.docker.yaml")
	traefikURL := "http://" + compose("port", "traefik", "8080")
	name := "traefik-" + project + "@docker"
	waitFor(t, "Traefik to read the container's labels", func() bool {
		var services []struct{ Name string }
		return tryGetJSON(t.Context(), traefikURL+"/api/http/services", &services) == nil &&
			slices.ContainsFunc(services, func(s struct{ Name string }) bool { return s.Name == name })
	})

	var routingGraph graphJSON
	getJSON(t, startApp(t, traefikURL)+"/api/graph", &routingGraph)

	finding, _ := lo.Find(routingGraph.Findings, func(f findingJSON) bool { return f.Node == "service:"+name })
	if finding.Check != "unused-service" || !strings.Contains(finding.Detail, "Docker provider creates a default service") {
		t.Errorf("finding = %+v, want the service unused and explained; all: %+v", finding, routingGraph.Findings)
	}
}
