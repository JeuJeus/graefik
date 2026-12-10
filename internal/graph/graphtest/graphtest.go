// Package graphtest builds routing fixtures for the tests of graph and the
// packages built on it. Only tests import it.
package graphtest

import (
	"math"
	"slices"
	"strings"
	"unicode"

	"github.com/samber/lo"

	"github.com/JeuJeus/graefik/internal/graph"
)

// DefaultOptions are Traefik's entrypoint defaults: sanitizePath on,
// encodeQuerySemicolons off.
func DefaultOptions() graph.RequestOptions { return graph.RequestOptions{SanitizePath: true} }

// OrderedRouter is an enabled file router on entrypoint web without TLS.
func OrderedRouter(name, rule string, priority int64) graph.Router {
	return graph.Router{
		Name: name, Provider: "file", EntryPoints: []string{"web"}, Service: "app@file",
		Status: graph.StatusEnabled, Rule: rule, Priority: priority,
	}
}

// TracedRouting is routers behind the entrypoints web and websecure, both
// with Traefik's default request options.
func TracedRouting(routers ...graph.Router) graph.Routing {
	return graph.Routing{
		EntryPoints: []graph.EntryPoint{{Name: "web", Request: DefaultOptions()}, {Name: "websecure", Request: DefaultOptions()}},
		Routers:     routers,
	}
}

// WithEntryPointRedirect is routing with Traefik's redirect from one entrypoint
// to another: the internal router and middleware it creates for it.
func WithEntryPointRedirect(routing graph.Routing, from, to, scheme string) graph.Routing {
	// Traefik joins the runs of letters and digits of the name with "-"
	// (v3.8.1 pkg/provider/configuration.go Normalize).
	name := strings.Join(strings.FieldsFunc(from+"-to-"+to, func(c rune) bool { return !unicode.IsLetter(c) && !unicode.IsNumber(c) }), "-")
	redirect := graph.Router{
		Name: name + "@internal", Provider: "internal", EntryPoints: []string{from},
		Middlewares: []string{"redirect-" + name + "@internal"}, Service: "noop@internal",
		Status: graph.StatusEnabled, Rule: "HostRegexp(`^.+$`)", Priority: math.MaxInt64 - 1,
	}
	routing.Routers = append(slices.Clone(routing.Routers), redirect)
	routing.Middlewares = append(slices.Clone(routing.Middlewares),
		graph.Middleware{Name: "redirect-" + name + "@internal", Type: "redirectscheme"})
	routing.EntryPoints = lo.Map(routing.EntryPoints, func(ep graph.EntryPoint, _ int) graph.EntryPoint {
		if ep.Name == from {
			ep.RedirectTo, ep.RedirectScheme = to, scheme
		}
		return ep
	})
	return routing
}
