//go:build e2e_k8s

package k8s_test

import (
	"regexp"
	"testing"
)

// Traefik names what the CRD provider reads <namespace>-<name>-<hash>@kubernetescrd.
func TestCRD_AnIngressRouteBecomesARouterWithItsService(t *testing.T) {
	cluster := startCluster(t)
	traefikURL := cluster.startTraefik(t)

	router := routers(t, traefikURL, regexp.MustCompile(`^shop-web-[0-9a-f]+@kubernetescrd$`))

	if want := "shop-web-whoami-80@kubernetescrd"; router.Service == "" {
		t.Errorf("router %s has no service, want one like %s", router.Name, want)
	}
}
