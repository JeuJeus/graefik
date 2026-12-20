//go:build e2e_k8s

package k8s_test

import (
	"regexp"
	"strings"
	"testing"
)

// Traefik names what the CRD provider reads <namespace>-<name>-<hash>@kubernetescrd.
func TestCRD_AnIngressRouteBecomesARouterWithItsService(t *testing.T) {
	cluster := startCluster(t)
	traefikURL := cluster.startTraefik(t)
	cluster.apply(t, "testdata/shop.yaml")

	router := routers(t, traefikURL, regexp.MustCompile(`^shop-web-[0-9a-f]+@kubernetescrd$`))

	// The provider names the service of a one-backend route like the router.
	if want := strings.TrimSuffix(router.Name, "@kubernetescrd"); router.Service != want {
		t.Errorf("service of %s = %q, want %q", router.Name, router.Service, want)
	}
}
