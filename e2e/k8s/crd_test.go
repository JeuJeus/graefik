//go:build e2e_k8s

package k8s_test

import (
	"regexp"
	"slices"
	"strings"
	"testing"
)

// One cluster for all of them: starting it takes most of the time. Traefik
// names what the CRD provider reads <namespace>-<name>[-<hash>]@kubernetescrd.
func TestCRD(t *testing.T) {
	cluster := startCluster(t)
	traefikURL := cluster.startTraefik(t)
	cluster.apply(t, "testdata/platform.yaml")
	cluster.apply(t, "testdata/shop.yaml")
	shopRouter := regexp.MustCompile(`^shop-web-[0-9a-f]+@kubernetescrd$`)

	t.Run("an IngressRoute in its own namespace becomes a router with its service", func(t *testing.T) {
		router := router(t, traefikURL, shopRouter)

		// The provider names the service of a one-backend route like the router.
		if want := strings.TrimSuffix(router.Name, "@kubernetescrd"); router.Service != want {
			t.Errorf("service of %s = %q, want %q", router.Name, router.Service, want)
		}
	})

	t.Run("a Middleware from another namespace protects the router", func(t *testing.T) {
		const lanAllow = "platform-lan-allow@kubernetescrd"

		router := router(t, traefikURL, shopRouter)

		if !slices.Contains(router.Middlewares, lanAllow) {
			t.Errorf("middlewares of %s = %v, want %s among them", router.Name, router.Middlewares, lanAllow)
		}
		if got := middleware(t, traefikURL, lanAllow).Type; got != "ipallowlist" {
			t.Errorf("type of %s = %q, want ipallowlist", lanAllow, got)
		}
	})

	t.Run("a missing Middleware makes the router fail", func(t *testing.T) {
		router := router(t, traefikURL, regexp.MustCompile(`^shop-broken-[0-9a-f]+@kubernetescrd$`))

		const missing = "shop-no-such-middleware@kubernetescrd"
		if router.Status != "disabled" {
			t.Errorf("status of %s = %q, want disabled", router.Name, router.Status)
		}
		if !slices.ContainsFunc(router.Error, func(message string) bool { return strings.Contains(message, missing) }) {
			t.Errorf("errors of %s = %q, want one that names %s", router.Name, router.Error, missing)
		}
	})
}
