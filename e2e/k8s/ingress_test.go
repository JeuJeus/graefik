//go:build e2e_k8s

package k8s_test

import (
	"regexp"
	"slices"
	"testing"
)

var legacyRouter = regexp.MustCompile(`^legacy-site.*@kubernetes$`)

// Traefik names what the Ingress provider reads <namespace>-<name>-...@kubernetes.
func testIngressProvider(t *testing.T, traefikURL string) {
	t.Run("an Ingress becomes a router on the entrypoint its annotation names", checkIngressEntryPoint(traefikURL))
}

func checkIngressEntryPoint(traefikURL string) func(*testing.T) {
	return func(t *testing.T) {
		router := router(t, traefikURL, legacyRouter)

		if want := []string{"web"}; !slices.Equal(router.EntryPoints, want) {
			t.Errorf("entrypoints of %s = %v, want %v", router.Name, router.EntryPoints, want)
		}
	}
}
