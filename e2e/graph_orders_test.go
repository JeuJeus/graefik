//go:build e2e

package e2e_test

import (
	"slices"
	"testing"
)

func checkRouterOrders(g graphJSON) func(*testing.T) {
	return func(t *testing.T) {
		checkWebRouterOrder(t, routerOrder(t, g, "web", false))
		checkWebsecureRouterOrders(t, routerOrder(t, g, "websecure", false), routerOrder(t, g, "websecure", true))
		checkBounceRouterOrder(t, routerOrder(t, g, "bounce", false))
	}
}

// e2e/dynamic.yaml: timeline@file is the parent of timeline-1955@file.
func checkChildOrders(g graphJSON) func(*testing.T) {
	return func(t *testing.T) {
		want := []childOrderJSON{{Parent: "router:timeline@file", Routers: []string{"router:timeline-1955@file"}}}
		if !slices.EqualFunc(g.ChildOrders, want, func(a, b childOrderJSON) bool {
			return a.Parent == b.Parent && slices.Equal(a.Routers, b.Routers)
		}) {
			t.Errorf("childOrders = %+v, want %+v", g.ChildOrders, want)
		}
	}
}

func checkWebRouterOrder(t *testing.T, web routerOrderJSON) {
	t.Helper()
	if len(web.Routers) == 0 || web.Routers[0] != "router:web-to-websecure@internal" {
		t.Errorf("web order = %v, want the entrypoint redirect (priority MaxInt64-1) first", web.Routers)
	}
	if slices.Contains(web.Routers, "router:hell@file") {
		t.Errorf("web order = %v, want disabled hell@file left out", web.Routers)
	}
	if want := []tieJSON{{First: "router:biff-a@file", Second: "router:biff-b@file"}}; !slices.Equal(web.Ties, want) {
		t.Errorf("web ties = %v, want %v (marty/doc have other hosts)", web.Ties, want)
	}
}

// Traefik builds separate TLS and non-TLS handlers; child routers sit in their parent's.
func checkWebsecureRouterOrders(t *testing.T, plain, tls routerOrderJSON) {
	t.Helper()
	if !slices.Equal(tls.Routers, []string{"router:twinpines-admin@file"}) {
		t.Errorf("websecure TLS order = %v, want only twinpines-admin@file", tls.Routers)
	}
	if slices.Contains(plain.Routers, "router:timeline-1955@file") || !slices.Contains(plain.Routers, "router:twinpines-admin-plain@file") {
		t.Errorf("websecure order = %v, want twinpines-admin-plain@file and no child router", plain.Routers)
	}
}

// A file router with the priority of bounce's entrypoint redirect: the file
// provider precedes internal, so precedence decides the pair.
func checkBounceRouterOrder(t *testing.T, bounce routerOrderJSON) {
	t.Helper()
	want := []tieJSON{{First: "router:hillvalley@file", Second: "router:bounce-to-websecure@internal"}}
	if !slices.Equal(bounce.PrecedenceTies, want) || len(bounce.Ties) > 0 {
		t.Errorf("bounce precedence ties = %v, ties = %v, want precedence ties %v and no ties",
			bounce.PrecedenceTies, bounce.Ties, want)
	}
}

func routerOrder(t *testing.T, g graphJSON, entryPoint string, tls bool) routerOrderJSON {
	t.Helper()
	i := slices.IndexFunc(g.RouterOrders, func(o routerOrderJSON) bool { return o.EntryPoint == "entrypoint:"+entryPoint && o.TLS == tls })
	if i < 0 {
		t.Fatalf("router order of %s (TLS %v) missing in %+v", entryPoint, tls, g.RouterOrders)
	}
	return g.RouterOrders[i]
}
