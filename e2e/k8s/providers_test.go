//go:build e2e_k8s

package k8s_test

import (
	"regexp"
	"testing"
)

// One cluster and one Traefik for every provider: starting them takes most of
// the time. Each provider's routes live in their own namespaces.
func TestProviders(t *testing.T) {
	cluster := startCluster(t)
	traefikURL := cluster.startTraefik(t)
	cluster.apply(t, "testdata/platform.yaml")
	cluster.apply(t, "testdata/shop.yaml")
	cluster.apply(t, "testdata/legacy.yaml")
	cluster.apply(t, "testdata/gateway.yaml")
	for _, name := range []*regexp.Regexp{shopRouter, brokenRouter, legacyRouter, secureRouter, webRoute} {
		router(t, traefikURL, name) // Traefik has read the routes
	}
	appURL := startGraefik(t, traefikURL)
	routingGraph := graph(t, appURL)

	t.Run("Ingress provider", func(t *testing.T) { testIngressProvider(t, traefikURL, appURL, routingGraph) })
	t.Run("Gateway provider", func(t *testing.T) { testGatewayProvider(t, traefikURL) })
	t.Run("CRD provider", func(t *testing.T) { testCRDProvider(t, traefikURL, appURL, routingGraph) })
}
