//go:build e2e_k8s

package k8s_test

import (
	"regexp"
	"slices"
	"strings"
	"testing"
)

var (
	shopRouter   = regexp.MustCompile(`^shop-web-[0-9a-f]+@kubernetescrd$`)
	brokenRouter = regexp.MustCompile(`^shop-broken-[0-9a-f]+@kubernetescrd$`)
)

// One cluster for all of them: starting it takes most of the time. Traefik
// names what the CRD provider reads <namespace>-<name>[-<hash>]@kubernetescrd.
func TestCRD(t *testing.T) {
	cluster := startCluster(t)
	traefikURL := cluster.startTraefik(t)
	cluster.apply(t, "testdata/platform.yaml")
	cluster.apply(t, "testdata/shop.yaml")

	t.Run("an IngressRoute in its own namespace becomes a router with its service", checkRouterWithService(traefikURL))
	t.Run("a Middleware from another namespace protects the router", checkCrossNamespaceMiddleware(traefikURL))
	t.Run("a missing Middleware makes the router fail", checkMissingMiddleware(traefikURL))

	router(t, traefikURL, brokenRouter) // Traefik has read both routes
	appURL := startGraefik(t, traefikURL)
	routingGraph := graph(t, appURL)
	t.Run("graefik draws the router between its entrypoint and service", checkGraphEdges(routingGraph))
	t.Run("graefik gives middlewares their roles, missing ones included", checkGraphRoles(routingGraph))
	t.Run("graefik reports the broken router as an error", checkGraphErrors(routingGraph))
	t.Run("graefik notes that the allow-listed router is public without a login", checkGraphExposure(routingGraph))
	t.Run("a trace goes through the router", checkTrace(appURL))
}

func checkRouterWithService(traefikURL string) func(*testing.T) {
	return func(t *testing.T) {
		router := router(t, traefikURL, shopRouter)

		// The provider names the service of a one-backend route like the router.
		if want := strings.TrimSuffix(router.Name, "@kubernetescrd"); router.Service != want {
			t.Errorf("service of %s = %q, want %q", router.Name, router.Service, want)
		}
		qualified := router.Service + "@kubernetescrd"
		if used := service(t, traefikURL, qualified).UsedBy; !slices.Contains(used, router.Name) {
			t.Errorf("%s is used by %v, want %s among them", qualified, used, router.Name)
		}
	}
}

func checkCrossNamespaceMiddleware(traefikURL string) func(*testing.T) {
	return func(t *testing.T) {
		const lanAllow = "platform-lan-allow@kubernetescrd"

		router := router(t, traefikURL, shopRouter)

		if !slices.Contains(router.Middlewares, lanAllow) {
			t.Fatalf("middlewares of %s = %v, want %s among them", router.Name, router.Middlewares, lanAllow)
		}
		if got := middleware(t, traefikURL, lanAllow).Type; got != "ipallowlist" {
			t.Errorf("type of %s = %q, want ipallowlist", lanAllow, got)
		}
	}
}

func checkMissingMiddleware(traefikURL string) func(*testing.T) {
	return func(t *testing.T) {
		const missing = "shop-no-such-middleware@kubernetescrd"

		router := router(t, traefikURL, brokenRouter)

		if router.Status != "disabled" {
			t.Errorf("status of %s = %q, want disabled", router.Name, router.Status)
		}
		if !slices.ContainsFunc(router.Error, func(message string) bool { return strings.Contains(message, missing) }) {
			t.Errorf("errors of %s = %q, want one that names %s", router.Name, router.Error, missing)
		}
	}
}

func checkGraphEdges(routingGraph graphJSON) func(*testing.T) {
	return func(t *testing.T) {
		shop := nodeWithPrefix(t, routingGraph, "router:shop-web-")

		if !hasEdge(routingGraph, "entrypoint:web", shop.ID) {
			t.Errorf("no edge from entrypoint:web to %s", shop.ID)
		}
		if service := "service:" + strings.TrimPrefix(shop.ID, "router:"); !hasEdge(routingGraph, shop.ID, service) {
			t.Errorf("no edge from %s to %s", shop.ID, service)
		}
	}
}

func checkGraphRoles(routingGraph graphJSON) func(*testing.T) {
	return func(t *testing.T) {
		roles := map[string]string{}
		for _, m := range routingGraph.Middlewares {
			roles[m.Name] = m.Role
		}
		for name, want := range map[string]string{
			"platform-lan-allow@kubernetescrd":      "allow",
			"shop-no-such-middleware@kubernetescrd": "missing",
		} {
			if roles[name] != want {
				t.Errorf("role of %s = %q, want %q", name, roles[name], want)
			}
		}
	}
}

func checkGraphErrors(routingGraph graphJSON) func(*testing.T) {
	return func(t *testing.T) {
		broken := nodeWithPrefix(t, routingGraph, "router:shop-broken-")

		if broken.Status != "disabled" {
			t.Errorf("status of %s = %q, want disabled", broken.ID, broken.Status)
		}
		if !slices.ContainsFunc(routingGraph.Findings, func(f findingJSON) bool { return f.Level == "error" && "router:"+f.Router == broken.ID }) {
			t.Errorf("no error finding for %s; findings = %+v", broken.ID, routingGraph.Findings)
		}
	}
}

// A note, not a warning: the IP allow list limits who gets through.
func checkGraphExposure(routingGraph graphJSON) func(*testing.T) {
	return func(t *testing.T) {
		shop := nodeWithPrefix(t, routingGraph, "router:shop-web-")

		if !slices.ContainsFunc(routingGraph.Findings, func(f findingJSON) bool {
			return f.Check == "public-without-login" && f.Level == "note" && "router:"+f.Router == shop.ID
		}) {
			t.Errorf("no public-without-login note for %s; findings = %+v", shop.ID, routingGraph.Findings)
		}
	}
}

func checkTrace(appURL string) func(*testing.T) {
	return func(t *testing.T) {
		traced := trace(t, appURL, "web", "http://shop.example.test/")

		if len(traced.Hops) != 1 || traced.Hops[0].Outcome != "routed" {
			t.Fatalf("hops = %+v, want one that is routed", traced.Hops)
		}
		if routers := traced.Hops[0].Routers; len(routers) != 1 || !strings.HasPrefix(routers[0].Router, "router:shop-web-") {
			t.Errorf("routers = %+v, want shop-web", routers)
		}
	}
}
