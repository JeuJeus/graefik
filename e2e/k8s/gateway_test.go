//go:build e2e_k8s

package k8s_test

import (
	"regexp"
	"slices"
	"strings"
	"testing"
)

var (
	webRoute           = regexp.MustCompile(`^httproute-gw-web-.*@kubernetesgateway$`)
	webListener        = regexp.MustCompile(`^listener-web-http-[0-9a-f]+@kubernetesgateway$`)
	contestedRoute     = regexp.MustCompile(`^httproute-gw-contested-.*@kubernetesgateway$`)
	contestedCRDRouter = regexp.MustCompile(`^gw-contested-[0-9a-f]+@kubernetescrd$`)
	filteredRoute      = regexp.MustCompile(`^httproute-gw-filtered-.*@kubernetesgateway$`)
)

// Traefik names what the Gateway provider reads: a router per listener,
// listener-<listener>-http-<hash>@kubernetesgateway, that holds the entrypoint
// and is the parent of a router per route rule,
// httproute-<namespace>-<route>-gw-<namespace>-<gateway>-ep-<entrypoint>-<rule>-<hash>@kubernetesgateway.
func testGatewayProvider(t *testing.T, traefikURL, appURL string, routingGraph graphJSON) {
	t.Run("a Gateway listener becomes a router on the entrypoint of its port", checkListenerEntryPoint(traefikURL))
	t.Run("an HTTPRoute becomes a child router of the listener", checkHTTPRouteParent(traefikURL))
	t.Run("a filter and an ExtensionRef become middlewares of the route", checkHTTPRouteFilters(traefikURL))
	t.Run("graefik draws the HTTPRoute below its listener, between the entrypoint and its service", checkGatewayEdges(routingGraph))
	t.Run("graefik gives the ExtensionRef Middleware its role on the route", checkGatewayMiddlewareRole(routingGraph))
	t.Run("a trace goes through the listener to the HTTPRoute", checkGatewayTrace(appURL))
	t.Run("a CRD route of the same host wins over a Gateway route by priority, not provider precedence", checkSharedHostGoesByPriority(appURL))
}

func checkListenerEntryPoint(traefikURL string) func(*testing.T) {
	return func(t *testing.T) {
		listener := router(t, traefikURL, webListener)

		if want := []string{"web"}; !slices.Equal(listener.EntryPoints, want) {
			t.Errorf("entrypoints of %s = %v, want %v", listener.Name, listener.EntryPoints, want)
		}
	}
}

func checkHTTPRouteParent(traefikURL string) func(*testing.T) {
	return func(t *testing.T) {
		listener := router(t, traefikURL, webListener)

		route := router(t, traefikURL, webRoute)

		if want := []string{listener.Name}; !slices.Equal(route.ParentRefs, want) {
			t.Errorf("parents of %s = %v, want %v", route.Name, route.ParentRefs, want)
		}
		if len(route.EntryPoints) != 0 {
			t.Errorf("entrypoints of %s = %v, want none: the parent holds them", route.Name, route.EntryPoints)
		}
	}
}

func checkHTTPRouteFilters(traefikURL string) func(*testing.T) {
	return func(t *testing.T) {
		const extension = "gw-admin-only@kubernetescrd" // a Traefik Middleware, named by an ExtensionRef

		route := router(t, traefikURL, filteredRoute)

		if !slices.Contains(route.Middlewares, extension) {
			t.Errorf("middlewares of %s = %v, want %s among them", route.Name, route.Middlewares, extension)
		}
		if !slices.ContainsFunc(route.Middlewares, func(name string) bool { return strings.HasSuffix(name, "-requestheadermodifier-0@kubernetesgateway") }) {
			t.Errorf("middlewares of %s = %v, want one the provider made of the header filter", route.Name, route.Middlewares)
		}
	}
}

// A route has no entrypoint of its own: graefik reaches it from the entrypoint
// through the listener router that Traefik names as its parent, and Traefik
// puts a weighted service between the route and its backend.
func checkGatewayEdges(routingGraph graphJSON) func(*testing.T) {
	return func(t *testing.T) {
		listener := nodeWithPrefix(t, routingGraph, "router:listener-web-http-")
		route := nodeWithPrefix(t, routingGraph, "router:httproute-gw-web-")
		weighted := nodeWithPrefix(t, routingGraph, "service:httproute-gw-web-")

		for _, edge := range [][2]string{{"entrypoint:web", listener.ID}, {listener.ID, route.ID}, {route.ID, weighted.ID}} {
			if !hasEdge(routingGraph, edge[0], edge[1]) {
				t.Errorf("no edge from %s to %s", edge[0], edge[1])
			}
		}
	}
}

func checkGatewayMiddlewareRole(routingGraph graphJSON) func(*testing.T) {
	return func(t *testing.T) {
		const adminOnly = "gw-admin-only@kubernetescrd"

		route := nodeWithPrefix(t, routingGraph, "router:httproute-gw-filtered-")

		if !slices.Contains(route.Middlewares, adminOnly) {
			t.Errorf("middlewares of %s = %v, want %s among them", route.ID, route.Middlewares, adminOnly)
		}
		if i := slices.IndexFunc(routingGraph.Middlewares, func(m middlewareJSON) bool { return m.Name == adminOnly }); i < 0 || routingGraph.Middlewares[i].Role != "allow" {
			t.Errorf("role of %s is not allow; middlewares = %+v", adminOnly, routingGraph.Middlewares)
		}
	}
}

func checkGatewayTrace(appURL string) func(*testing.T) {
	return func(t *testing.T) {
		traced := trace(t, appURL, "web", "http://gateway.example.test/")

		if len(traced.Hops) != 1 || traced.Hops[0].Outcome != "routed" {
			t.Fatalf("hops = %+v, want one that is routed", traced.Hops)
		}
		routers := traced.Hops[0].Routers
		if len(routers) != 2 || !strings.Contains(routers[0].Router, "listener-web-http-") || !strings.Contains(routers[1].Router, "httproute-gw-web-") {
			t.Errorf("routers = %+v, want the listener router, then the HTTPRoute", routers)
		}
	}
}

// Traefik gives the CRD router the priority of its rule's length (30 here) and
// the Gateway route 24 below a listener router of 9, so the CRD router takes
// the request on priority alone. Provider precedence only decides ties, which a
// Gateway route cannot have with a top-level router: it sits behind its listener.
func checkSharedHostGoesByPriority(appURL string) func(*testing.T) {
	return func(t *testing.T) {
		traced := trace(t, appURL, "web", "http://contested.example.test/")

		if len(traced.Hops) != 1 || traced.Hops[0].Outcome != "routed" {
			t.Fatalf("hops = %+v, want one that is routed", traced.Hops)
		}
		routers := traced.Hops[0].Routers
		if len(routers) != 1 || !strings.Contains(routers[0].Router, "gw-contested-") || strings.Contains(routers[0].Router, "httproute-") {
			t.Errorf("routers = %+v, want only the CRD router", routers)
		}
		if over := traced.Hops[0].PrecedenceOver; len(over) != 0 {
			t.Errorf("precedenceOver = %v, want none: there is no tie", over)
		}
	}
}
