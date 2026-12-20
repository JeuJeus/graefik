//go:build e2e_k8s

package k8s_test

import (
	"regexp"
	"slices"
	"strings"
	"testing"
)

const legacyRouterName = "legacy-site-legacy-example-test@kubernetes"

const secureRouterName = "legacy-secure-secure-example-test@kubernetes"

var secureRouter = regexp.MustCompile("^" + regexp.QuoteMeta(secureRouterName) + "$")

var legacyRouter = regexp.MustCompile("^" + regexp.QuoteMeta(legacyRouterName) + "$")

// Traefik names what the Ingress provider reads <namespace>-<name>-<host>@kubernetes
// (dots in the host become dashes) and its services <namespace>-<service>-<port>.
func testIngressProvider(t *testing.T, traefikURL, appURL string, routingGraph graphJSON) {
	t.Run("an Ingress becomes a router with the entrypoint and middleware its annotations name", checkIngressRouter(traefikURL))
	t.Run("the Ingress's backend becomes the router's service", checkIngressService(traefikURL))
	t.Run("graefik draws the Ingress router between its entrypoint and service", checkIngressEdges(routingGraph))
	t.Run("graefik gives the Ingress router the role of the CRD Middleware it names", checkIngressMiddlewareRole(routingGraph))
	t.Run("graefik notes that the allow-listed Ingress is public without a login", checkIngressExposure(routingGraph))
	t.Run("a trace goes through the Ingress router", checkIngressTrace(appURL))
	t.Run("an Ingress annotated for TLS becomes a TLS router on websecure", checkIngressTLS(traefikURL))
	t.Run("graefik shows the TLS router as TLS and traces https through it", checkIngressTLSInGraefik(appURL, routingGraph))
}

func checkIngressRouter(traefikURL string) func(*testing.T) {
	return func(t *testing.T) {
		const lanAllow = "platform-lan-allow@kubernetescrd" // of the CRD provider: a cross-provider reference

		router := router(t, traefikURL, legacyRouter)

		if want := []string{"web"}; !slices.Equal(router.EntryPoints, want) {
			t.Errorf("entrypoints of %s = %v, want %v", router.Name, router.EntryPoints, want)
		}
		if !slices.Contains(router.Middlewares, lanAllow) {
			t.Errorf("middlewares of %s = %v, want %s among them", router.Name, router.Middlewares, lanAllow)
		}
	}
}

func checkIngressService(traefikURL string) func(*testing.T) {
	return func(t *testing.T) {
		router := router(t, traefikURL, legacyRouter)

		if want := "legacy-whoami-80"; router.Service != want {
			t.Fatalf("service of %s = %q, want %q", router.Name, router.Service, want)
		}
		if used := service(t, traefikURL, router.Service+"@kubernetes").UsedBy; !slices.Contains(used, router.Name) {
			t.Errorf("%s is used by %v, want %s among them", router.Service, used, router.Name)
		}
	}
}

func checkIngressEdges(routingGraph graphJSON) func(*testing.T) {
	return func(t *testing.T) {
		const router = "router:" + legacyRouterName

		if !hasEdge(routingGraph, "entrypoint:web", router) {
			t.Errorf("no edge from entrypoint:web to %s", router)
		}
		if service := "service:legacy-whoami-80@kubernetes"; !hasEdge(routingGraph, router, service) {
			t.Errorf("no edge from %s to %s", router, service)
		}
	}
}

func checkIngressExposure(routingGraph graphJSON) func(*testing.T) {
	return func(t *testing.T) {
		if !slices.ContainsFunc(routingGraph.Findings, func(f findingJSON) bool {
			return f.Check == "public-without-login" && f.Level == "note" && f.Router == legacyRouterName
		}) {
			t.Errorf("no public-without-login note for %s; findings = %+v", legacyRouterName, routingGraph.Findings)
		}
	}
}

func checkIngressTrace(appURL string) func(*testing.T) {
	return func(t *testing.T) {
		traced := trace(t, appURL, "web", "http://legacy.example.test/")

		if len(traced.Hops) != 1 || traced.Hops[0].Outcome != "routed" {
			t.Fatalf("hops = %+v, want one that is routed", traced.Hops)
		}
		if routers := traced.Hops[0].Routers; len(routers) != 1 || !strings.HasSuffix(routers[0].Router, legacyRouterName) {
			t.Errorf("routers = %+v, want %s", routers, legacyRouterName)
		}
	}
}

func checkIngressTLS(traefikURL string) func(*testing.T) {
	return func(t *testing.T) {
		router := router(t, traefikURL, secureRouter)

		if want := []string{"websecure"}; !slices.Equal(router.EntryPoints, want) {
			t.Errorf("entrypoints of %s = %v, want %v", router.Name, router.EntryPoints, want)
		}
		if router.TLS == nil {
			t.Errorf("%s has no tls, want the annotation to turn it on", router.Name)
		}
	}
}

func checkIngressTLSInGraefik(appURL string, routingGraph graphJSON) func(*testing.T) {
	return func(t *testing.T) {
		if node := nodeWithPrefix(t, routingGraph, "router:"+secureRouterName); !node.TLS {
			t.Errorf("%s is not shown as TLS", node.ID)
		}
		traced := trace(t, appURL, "websecure", "https://secure.example.test/")
		if len(traced.Hops) != 1 || traced.Hops[0].Outcome != "routed" {
			t.Errorf("hops = %+v, want one that is routed", traced.Hops)
		}
	}
}

// The reference crosses providers: @kubernetes names a Middleware of @kubernetescrd.
func checkIngressMiddlewareRole(routingGraph graphJSON) func(*testing.T) {
	return func(t *testing.T) {
		const lanAllow = "platform-lan-allow@kubernetescrd"

		legacy := nodeWithPrefix(t, routingGraph, "router:"+legacyRouterName)

		if !slices.Contains(legacy.Middlewares, lanAllow) {
			t.Errorf("middlewares of %s = %v, want %s among them", legacy.ID, legacy.Middlewares, lanAllow)
		}
		if i := slices.IndexFunc(routingGraph.Middlewares, func(m middlewareJSON) bool { return m.Name == lanAllow }); i < 0 || routingGraph.Middlewares[i].Role != "allow" {
			t.Errorf("role of %s is not allow; middlewares = %+v", lanAllow, routingGraph.Middlewares)
		}
	}
}
