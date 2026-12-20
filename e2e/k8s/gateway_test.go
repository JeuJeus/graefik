//go:build e2e_k8s

package k8s_test

import (
	"regexp"
	"slices"
	"testing"
)

var webRoute = regexp.MustCompile(`^httproute-gw-web-.*@kubernetesgateway$`)

// Traefik names what the Gateway provider reads httproute-<namespace>-<route>-gw-<namespace>-<gateway>-ep-<entrypoint>-<rule>-<hash>@kubernetesgateway.
func testGatewayProvider(t *testing.T, traefikURL string) {
	t.Run("an HTTPRoute becomes a router on the entrypoint of its Gateway listener", checkHTTPRouteEntryPoint(traefikURL))
}

func checkHTTPRouteEntryPoint(traefikURL string) func(*testing.T) {
	return func(t *testing.T) {
		router := router(t, traefikURL, webRoute)

		if want := []string{"web"}; !slices.Equal(router.EntryPoints, want) {
			t.Errorf("entrypoints of %s = %v, want %v", router.Name, router.EntryPoints, want)
		}
	}
}
