//go:build e2e_k8s

package k8s_test

import "testing"

// One cluster and one Traefik for every provider: starting them takes most of
// the time. Each provider's routes live in their own namespaces.
func TestProviders(t *testing.T) {
	cluster := startCluster(t)
	traefikURL := cluster.startTraefik(t)
	cluster.apply(t, "testdata/platform.yaml")
	cluster.apply(t, "testdata/shop.yaml")
	cluster.apply(t, "testdata/legacy.yaml")
	cluster.apply(t, "testdata/gateway.yaml")
	waitForRouters(t, traefikURL, shopRouter, brokenRouter, legacyRouter, secureRouter, webListener, webRoute, filteredRoute, contestedRoute, contestedCRDRouter)
	appURL := startGraefik(t, traefikURL)
	routingGraph := graph(t, appURL)

	t.Run("Ingress provider", func(t *testing.T) { testIngressProvider(t, traefikURL, appURL, routingGraph) })
	t.Run("Gateway provider", func(t *testing.T) { testGatewayProvider(t, traefikURL, appURL, routingGraph) })
	t.Run("CRD provider", func(t *testing.T) { testCRDProvider(t, traefikURL, appURL, routingGraph) })
	t.Run("graefik in the cluster", func(t *testing.T) { testGraefikInCluster(t, cluster, routingGraph) })
}
